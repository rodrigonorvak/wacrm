import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadAdsConnection, MetaAdsError, type MetaAdsClient } from '@/lib/meta-ads'
import { loadLinkedAccounts } from '@/lib/platform-ads'

export interface ClientAds {
  accountId: string
  client: MetaAdsClient
  adAccount: { id: string; currency: string }
}

export interface CompanyAdAccount {
  id: string
  currency: string
  /** Connected by the company itself, not by the Central. */
  own: boolean
  open: () => MetaAdsClient
}

const refuse = (err: unknown) => {
  if (err instanceof MetaAdsError) {
    return NextResponse.json({ error: err.message, reconnect: err.expired }, { status: 502 })
  }
  return toErrorResponse(err)
}

/** Ads routes of a company: its administrators, and the ad account it chose. */
export async function withClientAds(run: (ads: ClientAds) => Promise<object | NextResponse>) {
  try {
    const { accountId } = await requireRole('admin')
    const loaded = await loadAdsConnection(accountId)
    const id = loaded?.connection.ad_account_id
    if (!loaded || !id) return NextResponse.json({ error: 'Escolha uma conta de anúncios.' }, { status: 404 })
    const answer = await run({
      accountId,
      client: loaded.client,
      adAccount: { id, currency: loaded.connection.currency || 'BRL' },
    })
    return answer instanceof NextResponse ? answer : NextResponse.json(answer)
  } catch (err) {
    return refuse(err)
  }
}

/**
 * Visão geral of a company, for its administrators: the ad account it connected
 * and the ones the Central said are of this company. Never any other.
 */
export async function withCompanyAds(
  run: (accountId: string, accounts: CompanyAdAccount[]) => Promise<object | NextResponse>,
) {
  try {
    const { accountId } = await requireRole('admin')
    const [loaded, linked] = await Promise.all([loadAdsConnection(accountId), loadLinkedAccounts(accountId)])
    const ownId = loaded?.connection.ad_account_id
    const accounts: CompanyAdAccount[] = linked
      .filter((account) => account.id !== ownId)
      .map((account) => ({ ...account, own: false }))
    if (loaded && ownId) {
      accounts.unshift({ id: ownId, currency: loaded.connection.currency || 'BRL', own: true, open: () => loaded.client })
    }
    if (accounts.length === 0) return NextResponse.json({ error: 'Nenhuma conta de anúncios.' }, { status: 404 })
    const answer = await run(accountId, accounts)
    return answer instanceof NextResponse ? answer : NextResponse.json(answer)
  } catch (err) {
    return refuse(err)
  }
}
