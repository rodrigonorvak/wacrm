import { ForbiddenError } from '@/lib/auth/account'
import { requirePlatformAdmin, type PlatformAdminContext } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import type { MetaAppRow } from '@/lib/meta-apps'
import { canUseArea } from '@/lib/platform-areas'
import {
  listAdAccounts,
  loadAdsAccountRow,
  loadAdsLevel,
  metaAdsClient,
  MetaAdsError,
  readAdAccount,
  type AdAccount,
  type AdLevel,
  type AdRow,
  type MetaAdsClient,
} from '@/lib/meta-ads'
import { mapPool } from '@/lib/map-pool'
import { emptyOverview, type AccountOverview } from '@/lib/ads-overview'
import { loadAccountOverview, loadCreatives } from '@/lib/ads-overview-server'
import { listCollaborators } from '@/lib/platform-collaborators'
import { decrypt } from '@/lib/whatsapp/encryption'

/** Connecting portfolios and reading the whole list again: only the owner. */
export async function requireAdsOwner(): Promise<PlatformAdminContext> {
  const context = await requirePlatformAdmin()
  if (context.role !== 'super_admin') throw new ForbiddenError('Acesso restrito ao administrador mestre')
  return context
}

/** The owner, or a collaborator with the Anúncios area. */
export async function requireAdsViewer(): Promise<PlatformAdminContext> {
  const context = await requirePlatformAdmin()
  if (!canUseArea(context, 'ads')) throw new ForbiddenError('Área não liberada para você.')
  return context
}

export type Viewer = Pick<PlatformAdminContext, 'role' | 'userId'>

/** Connected somewhere, and handed to this person when not the owner. */
const isVisible = (viewer: Viewer) => (account: StoredAccount) =>
  !!(account.platform_connection_id || account.account_id) &&
  (viewer.role === 'super_admin' || account.manager_user_id === viewer.userId)

export interface PlatformAdAccount {
  id: string
  name: string
  currency: string
  status: number | null
  /** Portfolio of the company, or the client that connected it. */
  company: string
  portfolio: string | null
  /** Company of the CRM that sees it on the dashboard, chosen in the Central. */
  crmCompanyId: string | null
  source: 'platform' | 'client'
  managerId: string | null
  syncedAt: string | null
}

export interface CrmCompany {
  id: string
  name: string
}

export interface AdsManager {
  id: string
  name: string
  photo: string | null
  /** False when the access was cut: the accounts wait for someone else. */
  active: boolean
}

export interface PlatformAdsConnection {
  id: string
  name: string
  accounts: number
}

export interface AdsWarning {
  name: string
  message: string
  reconnect: boolean
}

export interface AccountReport {
  id: string
  rows: AdRow[]
  error?: string
  reconnect?: boolean
  updatedAt: number
}

interface StoredAccount {
  ad_account_id: string
  name: string
  currency: string
  status: number | null
  platform_connection_id: string | null
  /** Client that connected it in its own CRM. */
  account_id: string | null
  crm_account_id: string | null
  crm?: { name: string; deleted_at: string | null } | null
  manager_user_id: string | null
  last_synced_at: string | null
}

interface StoredConnection {
  id: string
  business_name: string
  platform_app_id: string
  access_token_enc: string
}

interface ClientConnection {
  account_id: string
  platform_app_id: string
  access_token_enc: string
  ad_account_id: string
  ad_account_name: string | null
  currency: string | null
  account: { name: string; deleted_at: string | null } | null
}

const PARALLEL = 5

const toWarning = (name: string, error: unknown): AdsWarning => {
  if (error instanceof MetaAdsError) return { name, message: error.message, reconnect: error.expired }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { name, message: 'A Meta demorou demais para responder.', reconnect: false }
  }
  console.error('[platform-ads] unexpected failure:', error)
  return { name, message: 'Não foi possível ler esta conta agora.', reconnect: false }
}

async function loadStored() {
  const admin = supabaseAdmin()
  const [connections, clients, accounts] = await Promise.all([
    admin
      .from('platform_ads_connections')
      .select('id, business_name, platform_app_id, access_token_enc')
      .order('business_name'),
    admin
      .from('meta_ads_connections')
      .select(
        'account_id, platform_app_id, access_token_enc, ad_account_id, ad_account_name, currency, account:accounts(name, deleted_at)',
      )
      .not('ad_account_id', 'is', null),
    admin
      .from('platform_ad_accounts')
      .select(
        'ad_account_id, name, currency, status, platform_connection_id, account_id, crm_account_id, manager_user_id, last_synced_at, crm:accounts!platform_ad_accounts_crm_account_id_fkey(name, deleted_at)',
      )
      .order('name'),
  ])
  const error = connections.error ?? clients.error ?? accounts.error
  if (error) throw error
  return {
    connections: (connections.data ?? []) as StoredConnection[],
    clients: ((clients.data ?? []) as unknown as ClientConnection[]).filter(
      (client) => client.account && !client.account.deleted_at,
    ),
    accounts: ((accounts.data ?? []) as unknown as StoredAccount[]).map((account) =>
      account.crm?.deleted_at ? { ...account, crm_account_id: null, crm: null } : account,
    ),
  }
}

/** Follows what each client has chosen in their own CRM. */
async function reconcileClients(stored: Awaited<ReturnType<typeof loadStored>>) {
  const wanted = new Map(stored.clients.map((client) => [client.ad_account_id, client]))
  const known = new Map(stored.accounts.map((account) => [account.ad_account_id, account]))
  const gone = stored.accounts
    .filter((account) => account.account_id && !wanted.has(account.ad_account_id))
    .map((account) => account.ad_account_id)
  const changed = [...wanted.values()].filter((client) => {
    const current = known.get(client.ad_account_id)?.account_id
    return !current || !stored.clients.some((c) => c.account_id === current && c.ad_account_id === client.ad_account_id)
  })
  if (gone.length === 0 && changed.length === 0) return stored

  const admin = supabaseAdmin()
  if (gone.length > 0) {
    const { error } = await admin.from('platform_ad_accounts').update({ account_id: null }).in('ad_account_id', gone)
    if (error) throw error
  }
  if (changed.length > 0) {
    const { error } = await admin.from('platform_ad_accounts').upsert(
      changed.map((client) => ({
        ad_account_id: client.ad_account_id,
        account_id: client.account_id,
        name: client.ad_account_name || client.ad_account_id,
        currency: client.currency || 'BRL',
      })),
    )
    if (error) throw error
  }
  return loadStored()
}

export async function loadPlatformAds(viewer: Viewer): Promise<{
  connections: PlatformAdsConnection[]
  accounts: PlatformAdAccount[]
}> {
  const { connections, clients, accounts } = await reconcileClients(await loadStored())
  const portfolio = new Map(connections.map((connection) => [connection.id, connection.business_name]))
  const company = new Map(clients.map((client) => [client.account_id, client.account?.name ?? 'Cliente']))
  return {
    connections: (viewer.role === 'super_admin' ? connections : []).map((connection) => ({
      id: connection.id,
      name: connection.business_name,
      accounts: accounts.filter((account) => account.platform_connection_id === connection.id).length,
    })),
    accounts: accounts
      .filter(isVisible(viewer))
      .map((account) => ({
        id: account.ad_account_id,
        name: account.name,
        currency: account.currency,
        status: account.status,
        // The client says more than the portfolio about whose account it is.
        company:
          (account.account_id && company.get(account.account_id)) ||
          account.crm?.name ||
          (account.platform_connection_id && portfolio.get(account.platform_connection_id)) ||
          'Sem empresa',
        portfolio: portfolio.get(account.platform_connection_id ?? '') ?? null,
        crmCompanyId: account.crm_account_id ?? null,
        source: account.platform_connection_id ? 'platform' : 'client',
        managerId: account.manager_user_id,
        syncedAt: account.last_synced_at,
      })),
  }
}

/** Companies of the CRM an ad account can be shown to. */
export async function loadCrmCompanies(): Promise<CrmCompany[]> {
  const { data, error } = await supabaseAdmin().from('accounts').select('id, name').is('deleted_at', null).order('name')
  if (error) throw error
  return (data ?? []) as CrmCompany[]
}

/** Ad accounts of the Central that were given to this company. */
export async function loadLinkedAccounts(
  crmAccountId: string,
): Promise<{ id: string; currency: string; open: () => MetaAdsClient }[]> {
  const { data, error } = await supabaseAdmin()
    .from('platform_ad_accounts')
    .select('ad_account_id, currency, connection:platform_ads_connections(platform_app_id, access_token_enc)')
    .eq('crm_account_id', crmAccountId)
    .not('platform_connection_id', 'is', null)
    .order('name')
  if (error) throw error
  type Row = { ad_account_id: string; currency: string; connection: Omit<StoredConnection, 'id' | 'business_name'> }
  const rows = (data ?? []) as unknown as Row[]
  const apps = await loadApps(rows.map((row) => row.connection.platform_app_id))
  return rows.map((row) => ({
    id: row.ad_account_id,
    currency: row.currency,
    open: () => clientOf(apps, row.connection),
  }))
}

export interface OwnAdAccount {
  id: string
  name: string
  currency: string
  status: number | null
  connectionId: string
  /** Who received it on the map. */
  managerId: string | null
  open: () => MetaAdsClient
}

/**
 * Accounts of the portfolios the owner connected in the Central. Accounts a
 * client connected stay out: their screen promises the CRM only reads.
 */
export async function loadOwnAccounts(): Promise<OwnAdAccount[]> {
  const { data, error } = await supabaseAdmin()
    .from('platform_ad_accounts')
    .select(
      'ad_account_id, name, currency, status, manager_user_id, connection:platform_ads_connections(id, platform_app_id, access_token_enc)',
    )
    .not('platform_connection_id', 'is', null)
    .order('name')
  if (error) throw error
  type Row = Pick<StoredAccount, 'ad_account_id' | 'name' | 'currency' | 'status' | 'manager_user_id'> & {
    connection: Omit<StoredConnection, 'business_name'>
  }
  const rows = (data ?? []) as unknown as Row[]
  const apps = await loadApps(rows.map((row) => row.connection.platform_app_id))
  return rows.map((row) => ({
    id: row.ad_account_id,
    name: row.name,
    currency: row.currency,
    status: row.status,
    connectionId: row.connection.id,
    managerId: row.manager_user_id,
    open: () => clientOf(apps, row.connection),
  }))
}

/** Who can receive accounts, plus who still holds some without access. */
export async function loadManagers(accounts: PlatformAdAccount[]): Promise<AdsManager[]> {
  const holders = new Set(accounts.map((account) => account.managerId))
  return (await listCollaborators())
    .map(({ id, name, photo, active, areas }) => ({ id, name, photo, active: active && areas.includes('ads') }))
    .filter((manager) => manager.active || holders.has(manager.id))
}

async function loadApps(ids: string[]): Promise<Map<string, MetaAppRow>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await supabaseAdmin()
    .from('platform_meta_apps')
    .select('*')
    .in('id', [...new Set(ids)])
  if (error) throw error
  return new Map(((data ?? []) as MetaAppRow[]).map((app) => [app.id, app]))
}

function clientOf(
  apps: Map<string, MetaAppRow>,
  connection: { platform_app_id: string; access_token_enc: string },
): MetaAdsClient {
  const app = apps.get(connection.platform_app_id)
  if (!app) throw new MetaAdsError('O app da Meta desta conexão não existe mais.', true)
  return metaAdsClient(app, decrypt(connection.access_token_enc))
}

/** Saves the accounts a portfolio released and forgets the ones it took back. */
export async function savePortfolioAccounts(connectionId: string, accounts: AdAccount[]) {
  const admin = supabaseAdmin()
  const { error } = await admin.from('platform_ad_accounts').upsert(
    accounts.map((account) => ({
      ad_account_id: account.id,
      name: account.name,
      currency: account.currency,
      status: account.status ?? null,
      platform_connection_id: connectionId,
      last_synced_at: new Date().toISOString(),
    })),
  )
  if (error) throw error
  const { data, error: readError } = await admin
    .from('platform_ad_accounts')
    .select('ad_account_id')
    .eq('platform_connection_id', connectionId)
  if (readError) throw readError
  const kept = new Set(accounts.map((account) => account.id))
  const gone = (data ?? []).map((row) => row.ad_account_id as string).filter((id) => !kept.has(id))
  if (gone.length > 0) {
    const { error: goneError } = await admin
      .from('platform_ad_accounts')
      .update({ platform_connection_id: null })
      .eq('platform_connection_id', connectionId)
      .in('ad_account_id', gone)
    if (goneError) throw goneError
  }
}

/** Null when Meta says this portfolio releases nothing any more. Any other failure goes up. */
async function readPortfolio(client: MetaAdsClient): Promise<AdAccount[] | null> {
  try {
    const found = await listAdAccounts(client)
    return found.length > 0 ? found : null
  } catch (error) {
    if (error instanceof MetaAdsError && error.ended) return null
    throw error
  }
}

/** The contract ended or the client took the access back: its accounts leave the Central. */
async function releasePortfolio(connectionId: string) {
  const { error } = await supabaseAdmin()
    .from('platform_ad_accounts')
    .update({ platform_connection_id: null })
    .eq('platform_connection_id', connectionId)
  if (error) throw error
}

/**
 * Reads names and status again from Meta. One failure does not stop the rest,
 * and only a clear answer from Meta takes accounts out.
 */
export async function syncPlatformAds(): Promise<AdsWarning[]> {
  const { connections, clients, accounts } = await reconcileClients(await loadStored())
  const apps = await loadApps([...connections, ...clients].map((item) => item.platform_app_id))
  const warnings: AdsWarning[] = []

  await mapPool(connections, PARALLEL, async (connection) => {
    try {
      const found = await readPortfolio(clientOf(apps, connection))
      if (found) return await savePortfolioAccounts(connection.id, found)
      if (!accounts.some((account) => account.platform_connection_id === connection.id)) return
      await releasePortfolio(connection.id)
      warnings.push({
        name: connection.business_name,
        message: 'A Meta não libera mais as contas deste portfólio. Elas saíram da Central.',
        reconnect: false,
      })
    } catch (error) {
      warnings.push(toWarning(connection.business_name, error))
    }
  })

  const onlyClient = accounts.filter((account) => account.account_id && !account.platform_connection_id)
  await mapPool(onlyClient, PARALLEL, async (account) => {
    const connection = clients.find((client) => client.account_id === account.account_id)
    if (!connection) return
    try {
      const found = await readAdAccount(clientOf(apps, connection), account.ad_account_id)
      const { error } = await supabaseAdmin()
        .from('platform_ad_accounts')
        .update({
          name: found.name,
          currency: found.currency,
          status: found.status ?? null,
          last_synced_at: new Date().toISOString(),
        })
        .eq('ad_account_id', account.ad_account_id)
      if (error) throw error
    } catch (error) {
      warnings.push(toWarning(account.name, error))
    }
  })
  return warnings
}

const CACHE_MS = 5 * 60_000
const cache = new Map<string, { at: number; rows: Promise<unknown> }>()

/** Five minutes per account, level and period. Failures are not kept. */
export function cachedRows<T>(key: string, refresh: boolean, load: () => Promise<T>): { at: number; rows: Promise<T> } {
  const now = Date.now()
  for (const [old, entry] of cache) if (now - entry.at > CACHE_MS) cache.delete(old)
  const found = cache.get(key)
  if (found && !refresh) return found as { at: number; rows: Promise<T> }
  const entry = { at: now, rows: load() }
  cache.set(key, entry)
  entry.rows.catch(() => {
    if (cache.get(key) === entry) cache.delete(key)
  })
  return entry
}

/** After a change, the numbers kept for this account no longer tell its state. */
export function forgetAccountRows(accountId: string) {
  for (const key of cache.keys()) if (key.split('|').includes(accountId)) cache.delete(key)
}

export interface ReportRequest {
  accountIds: string[]
  level: AdLevel
  range: { since: string; until: string }
  all: boolean
  refresh: boolean
}

/** The asked accounts with the token of each one. Refuses any outside the person's access. */
async function openAccounts(viewer: Viewer, accountIds: string[]) {
  const { connections, clients, accounts } = await loadStored()
  const visible = new Map(
    accounts
      .filter(isVisible(viewer))
      .map((account) => [account.ad_account_id, account]),
  )
  if (accountIds.some((id) => !visible.has(id))) {
    throw new ForbiddenError('Conta de anúncios fora do seu acesso.')
  }
  const apps = await loadApps([...connections, ...clients].map((item) => item.platform_app_id))
  return accountIds.map((id) => {
    const account = visible.get(id)!
    return {
      account,
      open(): MetaAdsClient {
        const connection =
          connections.find((item) => item.id === account.platform_connection_id) ??
          clients.find((item) => item.account_id === account.account_id)
        if (!connection) throw new MetaAdsError('A conexão desta conta foi retirada.', true)
        return clientOf(apps, connection)
      },
    }
  })
}

/** Funnel, states and CRM sales of each account, for the Visão geral. */
export async function loadPlatformOverview(
  viewer: Viewer,
  accountIds: string[],
  range: { since: string; until: string },
  refresh: boolean,
): Promise<AccountOverview[]> {
  return mapPool(await openAccounts(viewer, accountIds), PARALLEL, async ({ account, open }) => {
    const id = account.ad_account_id
    try {
      const client = open()
      const crmAccountId = account.account_id ?? account.crm_account_id ?? null
      const entry = cachedRows(['overview', id, crmAccountId, range.since, range.until].join('|'), refresh, () =>
        loadAccountOverview(client, { id, crmAccountId, anyCrm: true }, range),
      )
      return { ...(await entry.rows), updatedAt: entry.at }
    } catch (error) {
      const warning = toWarning(account.name, error)
      return { ...emptyOverview(id), error: warning.message, reconnect: warning.reconnect, updatedAt: Date.now() }
    }
  })
}

export async function loadPlatformCreatives(viewer: Viewer, accountId: string, adIds: string[], withVideo: boolean) {
  const [{ open }] = await openAccounts(viewer, [accountId])
  return loadCreatives(open(), accountId, adIds, withVideo)
}

/** Reads each account with its own token. An account that fails brings its error. */
export async function loadPlatformReport(viewer: Viewer, request: ReportRequest): Promise<AccountReport[]> {
  const { range, level, all, refresh } = request

  return mapPool(await openAccounts(viewer, request.accountIds), PARALLEL, async ({ account, open }) => {
    const id = account.ad_account_id
    try {
      const client = open()
      const key = (name: AdLevel, every: boolean) => [id, name, range.since, range.until, every].join('|')
      const read = (name: Exclude<AdLevel, 'account'>, every: boolean) =>
        cachedRows(key(name, every), refresh, () =>
          loadAdsLevel(client, { id, currency: account.currency }, name, range, every),
        )
      const entry =
        level === 'account'
          ? cachedRows(key('account', false), refresh, async () => [
              await loadAdsAccountRow(client, id, range, read('campaign', false).rows),
            ])
          : read(level, all)
      return { id, rows: await entry.rows, updatedAt: entry.at }
    } catch (error) {
      const warning = toWarning(account.name, error)
      return { id, rows: [], error: warning.message, reconnect: warning.reconnect, updatedAt: Date.now() }
    }
  })
}
