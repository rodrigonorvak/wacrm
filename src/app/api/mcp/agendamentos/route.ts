import { NextResponse } from 'next/server'
import { executarAgendados } from '@/lib/ads-mcp/actions'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Called every minute by the database scheduler (pg_cron). It only runs
 * actions already scheduled whose time has come, so an extra call changes
 * nothing.
 */
export async function GET() {
  try {
    return NextResponse.json(await executarAgendados(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[mcp/agendamentos]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
