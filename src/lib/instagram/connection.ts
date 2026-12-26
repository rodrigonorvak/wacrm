import { supabaseAdmin } from '@/lib/flows/admin-client'
import type { MetaAppRow } from '@/lib/meta-apps'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import {
  exchangeCode, explainInstagramError, getTokenOwner, inspectToken, InstagramApiError,
  listInstagramAccounts, REQUIRED_PERMISSIONS, subscribeAccount, unsubscribeAccount, type InstagramAccount,
} from './api'

export type ConnectionStatus = 'choosing' | 'connected' | 'error' | 'reconnect'

export interface InstagramConnection {
  id: string
  account_id: string
  status: ConnectionStatus
  external_account_id: string | null
  username: string | null
  access_token_enc: string
  token_expires_at: string | null
  permissions: string[]
  last_error: string | null
  last_event_at: string | null
}

const COLUMNS =
  'id, account_id, status, external_account_id, username, access_token_enc, token_expires_at, permissions, last_error, last_event_at'

/** A problem to show as it is on the connection screen. */
export class ConnectionError extends Error {}

export async function loadInstagramConnection(accountId: string): Promise<InstagramConnection | null> {
  const { data, error } = await supabaseAdmin()
    .from('channel_connections')
    .select(COLUMNS)
    .eq('account_id', accountId)
    .eq('channel', 'instagram')
    .maybeSingle()
  if (error) throw error
  return data as InstagramConnection | null
}

/** What the browser may know. The token never leaves the server. */
export function toPublicConnection(connection: InstagramConnection) {
  return {
    status: connection.status,
    username: connection.username,
    external_account_id: connection.external_account_id,
    token_expires_at: connection.token_expires_at,
    permissions: connection.permissions,
    last_error: connection.last_error,
    last_event_at: connection.last_event_at,
  }
}

async function update(id: string, patch: Record<string, unknown>) {
  const { error } = await supabaseAdmin()
    .from('channel_connections')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) {
    if (error.code === '23505') {
      throw new ConnectionError('Esta conta do Instagram já está conectada em outra empresa.')
    }
    throw error
  }
}

/** Stops trying with an access that ended and asks the company to reconnect. */
export async function markReconnect(connectionId: string, error: unknown) {
  await update(connectionId, { status: 'reconnect', last_error: explainInstagramError(error) })
}

/** Finishes the login. The company is the one that started it. */
export async function finishInstagramLogin(input: {
  app: MetaAppRow
  accountId: string
  userId: string
  code: string
  redirectUri: string
}): Promise<ConnectionStatus> {
  const { app, accountId, userId } = input
  const exchanged = await exchangeCode(app, input.code, input.redirectUri)
  const { permissions, expiresAt } = await inspectToken(app, exchanged.token)
  const missing = REQUIRED_PERMISSIONS.filter((permission) => !permissions.includes(permission))
  if (missing.length > 0) {
    throw new ConnectionError('A Meta ainda não liberou as mensagens desta conta para o CRM. A liberação para todas as contas depende da análise da Meta. Fale com o suporte da Malybo.')
  }
  const accounts = await listInstagramAccounts(exchanged.token)
  if (accounts.length === 0) {
    throw new ConnectionError('Nenhuma conta do Instagram foi liberada. Conecte de novo e marque uma conta profissional.')
  }
  const owner = await getTokenOwner(exchanged.token).catch(() => null)

  const previous = await loadInstagramConnection(accountId)
  const chosen =
    accounts.find((account) => account.id === previous?.external_account_id) ??
    (accounts.length === 1 ? accounts[0] : null)
  if (previous?.external_account_id && previous.external_account_id !== chosen?.id) {
    await stopNotices(previous)
  }

  const { data, error } = await supabaseAdmin()
    .from('channel_connections')
    .upsert(
      {
        account_id: accountId,
        channel: 'instagram',
        platform_app_id: app.id,
        config_id: app.instagram_config_id,
        status: 'choosing',
        external_account_id: null,
        username: null,
        business_id: owner?.businessId ?? null,
        meta_user_id: owner?.userId ?? null,
        access_token_enc: encrypt(exchanged.token),
        token_expires_at: expiresAt ?? exchanged.expiresAt,
        permissions,
        last_error: null,
        connected_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id,channel' },
    )
    .select(COLUMNS)
    .single()
  if (error) throw error
  if (!chosen) return 'choosing'
  return activateAccount(data as InstagramConnection, exchanged.token, chosen)
}

async function activateAccount(
  connection: InstagramConnection,
  token: string,
  account: InstagramAccount,
): Promise<ConnectionStatus> {
  // Reserve the account first: the database refuses one that belongs to
  // another company, before anything changes at Meta.
  await update(connection.id, {
    external_account_id: account.id,
    username: account.username,
    status: 'error',
    last_error: 'Ligando os avisos de mensagem.',
  })
  try {
    await subscribeAccount(account.id, token)
  } catch (error) {
    const status = error instanceof InstagramApiError && error.needsReconnect ? 'reconnect' : 'error'
    await update(connection.id, { status, last_error: explainInstagramError(error) })
    return status
  }
  await update(connection.id, { status: 'connected', last_error: null })
  return 'connected'
}

export async function chooseInstagramAccount(accountId: string, externalId: string): Promise<ConnectionStatus> {
  const connection = await loadInstagramConnection(accountId)
  if (!connection) throw new ConnectionError('Conecte o Instagram primeiro.')
  const token = decrypt(connection.access_token_enc)
  const account = (await listInstagramAccounts(token)).find((item) => item.id === externalId)
  if (!account) throw new ConnectionError('Esta conta não foi liberada para o CRM.')
  const status = await activateAccount(connection, token, account)
  if (connection.external_account_id && connection.external_account_id !== account.id) {
    await stopNotices(connection)
  }
  return status
}

/** Best effort: the access may already have been removed at Meta. */
async function stopNotices(connection: InstagramConnection): Promise<boolean> {
  if (!connection.external_account_id) return true
  try {
    await unsubscribeAccount(connection.external_account_id, decrypt(connection.access_token_enc))
    return true
  } catch (error) {
    console.warn('[instagram] could not stop notices:', explainInstagramError(error))
    return false
  }
}

/** Erases the token. Conversations and contacts stay. */
export async function disconnectInstagram(accountId: string): Promise<{ noticesStopped: boolean }> {
  const connection = await loadInstagramConnection(accountId)
  if (!connection) return { noticesStopped: true }
  const noticesStopped = await stopNotices(connection)
  const { error } = await supabaseAdmin().from('channel_connections').delete().eq('id', connection.id)
  if (error) throw error
  return { noticesStopped }
}
