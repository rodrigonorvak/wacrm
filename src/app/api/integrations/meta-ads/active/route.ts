import { NextResponse } from 'next/server'
import { hasRunningAds } from '@/lib/ads-overview-server'
import { withClientAds } from '@/lib/client-ads'
import { cachedRows } from '@/lib/platform-ads'

/** Decides if the ads block opens on the dashboard. Any doubt keeps it closed. */
export async function GET() {
  const answer = await withClientAds(async ({ accountId, client, adAccount }) => ({
    active: await cachedRows(`active|${accountId}|${adAccount.id}`, false, () => hasRunningAds(client, adAccount.id)).rows,
  }))
  return answer.ok ? answer : NextResponse.json({ active: false })
}
