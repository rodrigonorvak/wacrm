import type { supabaseAdmin } from './admin-client'
import type { ContactEvent } from './contact-trigger'
import { startRunForContactEvent } from './engine'

type AdminClient = ReturnType<typeof supabaseAdmin>

const BATCH = 10
/** Someone in another flow, or with a person of the team, is tried again after this. */
const BUSY_RETRY_MS = 2 * 60_000

/** Starts the flows waiting for something that happened to a contact (migration 122). */
export async function processContactEvents(
  db: AdminClient,
  budgetMs = 30_000,
): Promise<{ started: number; skipped: number; failed: number }> {
  const deadline = Date.now() + budgetMs
  const total = { started: 0, skipped: 0, failed: 0 }
  const { error: datesError } = await db.rpc('queue_flow_dates')
  if (datesError) console.error('[flows/contact-events] dates:', datesError.message)
  while (Date.now() < deadline) {
    const { data, error } = await db.rpc('claim_contact_events', { p_limit: BATCH })
    if (error) throw new Error(error.message)
    const events = (data ?? []) as (ContactEvent & { attempts: number })[]
    if (events.length === 0) break
    for (const result of await Promise.all(events.map((event) => processEvent(db, event)))) {
      if (result) total[result] += 1
    }
  }
  return total
}

async function processEvent(db: AdminClient, event: ContactEvent & { attempts: number }) {
  const finish = async (patch: Record<string, unknown>) => {
    const { error } = await db.from('flow_contact_events').update(patch).eq('id', event.id)
    if (!error) return
    // The same change happened again meanwhile and already waits in the queue.
    if (error.code === '23505' && patch.status === 'pending') {
      await db.from('flow_contact_events')
        .update({ status: 'skipped', reason: 'repeated', finished_at: new Date().toISOString() }).eq('id', event.id)
      return
    }
    console.error('[flows/contact-events] update failed:', error.message)
  }
  const later = (ms: number, reason: string) =>
    finish({ status: 'pending', locked_at: null, run_at: new Date(Date.now() + ms).toISOString(), reason })
  try {
    const result = await startRunForContactEvent(db, event)
    if (result.outcome === 'busy') {
      // Waiting for its turn is not a failed attempt.
      await later(BUSY_RETRY_MS, 'busy')
      return null
    }
    await finish({
      status: result.outcome === 'started' ? 'done' : 'skipped',
      reason: result.reason ?? null,
      finished_at: new Date().toISOString(),
    })
    return result.outcome
  } catch (err) {
    // Nothing started yet (see startRunForContactEvent), so trying again is safe.
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500)
    console.error('[flows/contact-events] not started:', message)
    // Each time later; after a day it is given up as too late.
    await later(Math.min(2 ** event.attempts, 30) * 60_000, message)
    return 'failed' as const
  }
}
