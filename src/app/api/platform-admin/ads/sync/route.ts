import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { requireAdsOwner, syncPlatformAds } from '@/lib/platform-ads'

export const maxDuration = 60

/** Reads the list of ad accounts again from Meta. */
export async function POST() {
  try {
    await requireAdsOwner()
    return NextResponse.json({ warnings: await syncPlatformAds() })
  } catch (err) {
    return toErrorResponse(err)
  }
}
