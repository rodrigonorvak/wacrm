import { NextResponse } from 'next/server'
import { hasRunningAds } from '@/lib/ads-overview-server'
import { withCompanyAds } from '@/lib/client-ads'
import { cachedRows } from '@/lib/platform-ads'

export const maxDuration = 60

/** Decides if the ads block opens on the dashboard. Any doubt keeps it closed. */
export async function GET() {
  const answer = await withCompanyAds(async (accountId, accounts) => {
    const running = await Promise.all(
      accounts.map(async ({ id, open }) => {
        try {
          return await cachedRows(`active|${accountId}|${id}`, false, () => hasRunningAds(open(), id)).rows
        } catch (error) {
          console.error('[client-ads] running ads not read:', error)
          return false
        }
      }),
    )
    return { active: running.includes(true) }
  })
  return answer.ok ? answer : NextResponse.json({ active: false })
}
