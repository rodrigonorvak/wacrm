import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { processDueFlowJobs, sweepStaleRuns } from '@/lib/flows/jobs'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Called every minute by the database scheduler (pg_cron). It only continues
 * waits that are already due and closes abandoned runs, so an extra call
 * changes nothing. The answer carries no customer data.
 */
export async function GET() {
  const db = supabaseAdmin()
  const headers = { 'Cache-Control': 'no-store' }
  try {
    const jobs = await processDueFlowJobs(db)
    const swept = new Date().getMinutes() % 10 === 0 ? await sweepStaleRuns(db) : 0
    return NextResponse.json({ ...jobs, swept }, { headers })
  } catch (error) {
    console.error('[flows/jobs]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'failed' }, { status: 500, headers })
  }
}
