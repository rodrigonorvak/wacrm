import { NextResponse } from 'next/server'
import type { AccountOverview } from '@/lib/ads-overview'
import { loadAccountOverview } from '@/lib/ads-overview-server'
import { withCompanyAds } from '@/lib/client-ads'
import { mapPool } from '@/lib/map-pool'
import { MetaAdsError, parseRange } from '@/lib/meta-ads'
import { cachedRows } from '@/lib/platform-ads'

export const maxDuration = 60

/** Funnel, creatives, states and sales of the company's ad accounts. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const range = parseRange(query.get('since'), query.get('until'))
  if (!range) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
  return withCompanyAds(async (accountId, accounts) => {
    // Reais and dollars are never added up.
    const { currency } = accounts[0]
    const same = accounts.filter((account) => account.currency === currency)
    let failure: unknown
    const reports = await mapPool(same, 5, async ({ id, own, open }): Promise<AccountOverview | null> => {
      const key = ['client-overview', accountId, id, range.since, range.until].join('|')
      try {
        const entry = cachedRows(key, query.get('refresh') === '1', () =>
          loadAccountOverview(open(), { id, crmAccountId: accountId }, range),
        )
        return { ...(await entry.rows), updatedAt: entry.at }
      } catch (error) {
        console.error('[client-ads] overview not read:', error)
        // Only who connected the account can connect it again.
        failure =
          error instanceof MetaAdsError && error.expired && !own
            ? new MetaAdsError('O acesso à conta de anúncios venceu. Fale com a Malybo para reconectar.')
            : error
        return null
      }
    })
    const read = reports.filter((report) => report !== null)
    if (read.length === 0) throw failure
    return {
      accounts: read,
      currency,
      missing: same.length - read.length,
      /** The campaigns page only reads what the company connected itself. */
      campaigns: accounts.some((account) => account.own),
    }
  })
}
