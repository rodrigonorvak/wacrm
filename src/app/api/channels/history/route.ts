import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { processWhatsAppHistory } from '@/lib/whatsapp/history'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** The database scheduler calls it when part of the history was left behind (migration 118). */
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'no-store' }
  if (!(await isCronRequest(request, supabaseAdmin))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403, headers })
  }
  try {
    return NextResponse.json(await processWhatsAppHistory(), { headers })
  } catch (error) {
    console.error('[channels/history]', (error as { message?: string })?.message ?? error)
    return NextResponse.json({ error: 'failed' }, { status: 500, headers })
  }
}
