import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { processContactEvents } from '@/lib/flows/contact-events'
import { processDueFlowJobs, sweepStaleRuns } from '@/lib/flows/jobs'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Called every minute by the database scheduler (pg_cron). It only continues
 * waits that are already due, starts flows whose contact event is in the queue
 * and closes abandoned runs, so an extra call
 * changes nothing. The answer carries no customer data.
 */
export async function GET() {
  const db = supabaseAdmin()
  const headers = { 'Cache-Control': 'no-store' }
  try {
    const startedAt = Date.now()
    const jobs = await processDueFlowJobs(db, 15_000)
    const events = await processContactEvents(db, Math.max(5_000, 30_000 - (Date.now() - startedAt))).catch((error) => {
      console.error('[flows/jobs] contact events:', error instanceof Error ? error.message : error)
      return null
    })
    const swept = new Date().getMinutes() % 10 === 0 ? await sweepStaleRuns(db) : 0
    return NextResponse.json({ ...jobs, events, swept }, { headers })
  } catch (error) {
    console.error('[flows/jobs]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'failed' }, { status: 500, headers })
  }
}
