import { supabaseAdmin } from './admin-client'
import { endUnansweredQuestion, resumeWaitingRun, RunBusyError } from './engine'
import { resolveFallbackPolicy } from './fallback'

type AdminClient = ReturnType<typeof supabaseAdmin>

interface FlowJob {
  id: string
  flow_run_id: string
  node_key: string
  run_at: string
  attempts: number
  /** The deadline of a question, not a wait. */
  block_state?: string | null
}

const BATCH = 10
const MAX_ATTEMPTS = 5

/** Wakes up every flow whose wait is over, until done or out of time. */
export async function processDueFlowJobs(
  db: AdminClient,
  budgetMs = 40_000,
): Promise<{ resumed: number; skipped: number; failed: number }> {
  const deadline = Date.now() + budgetMs
  const total = { resumed: 0, skipped: 0, failed: 0 }
  while (Date.now() < deadline) {
    const { data, error } = await db.rpc('claim_flow_jobs', { p_limit: BATCH })
    if (error) throw new Error(error.message)
    const jobs = (data ?? []) as FlowJob[]
    if (jobs.length === 0) break
    const results = await Promise.all(jobs.map((job) => processJob(db, job)))
    for (const result of results) total[result] += 1
  }
  return total
}

async function processJob(
  db: AdminClient,
  job: FlowJob,
): Promise<'resumed' | 'skipped' | 'failed'> {
  try {
    const outcome = job.block_state
      ? await endUnansweredQuestion(db, { ...job, block_state: job.block_state })
      : await resumeWaitingRun(db, job)
    await finishJob(db, job.id, {
      status: outcome === 'resumed' ? 'done' : 'canceled',
      finished_at: new Date().toISOString(),
    })
    return outcome
  } catch (err) {
    if (err instanceof RunBusyError) {
      // Backdated: taken again in about 5 minutes, without counting as a failure.
      await finishJob(db, job.id, {
        status: 'running', attempts: job.attempts - 1, locked_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      })
      return 'skipped'
    }
    // Nothing was sent yet (see resumeWaitingRun), so trying again is safe.
    const message = err instanceof Error ? err.message : String(err)
    console.error('[flows/jobs] resume failed:', message)
    const retry = job.attempts < MAX_ATTEMPTS
    await finishJob(
      db,
      job.id,
      retry
        ? {
            // run_at stays as the original time. The lock is backdated so the
            // job is taken again after 1, 2, 4, 8 minutes.
            status: 'running',
            locked_at: new Date(
              Date.now() - (10 - 2 ** (job.attempts - 1)) * 60_000,
            ).toISOString(),
            last_error: message.slice(0, 500),
          }
        : {
            status: 'failed',
            last_error: message.slice(0, 500),
            finished_at: new Date().toISOString(),
          },
    )
    if (!retry) {
      // Frees the contact: a stuck active run would block every new flow.
      await db
        .from('flow_runs')
        .update({
          status: 'failed',
          ended_at: new Date().toISOString(),
          end_reason: 'resume_failed',
          resume_at: null,
        })
        .eq('id', job.flow_run_id)
        .eq('status', 'active')
        .eq('current_node_key', job.node_key)
    }
    return 'failed'
  }
}

async function finishJob(
  db: AdminClient,
  jobId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from('flow_jobs').update(patch).eq('id', jobId)
  if (error) console.error('[flows/jobs] job update failed:', error.message)
}

type PolicyEmbed = { fallback_policy: unknown } | { fallback_policy: unknown }[] | null

/**
 * Ends runs whose customer never answered (default 24h). Without it, an
 * abandoned run blocks every new flow for that contact. Runs in a timed wait
 * are not abandoned and are left alone.
 */
export async function sweepStaleRuns(db: AdminClient): Promise<number> {
  const now = new Date()
  const { data: runs, error } = await db
    .from('flow_runs')
    .select(
      'id, last_advanced_at, block_state, flows ( fallback_policy ), flow_versions ( fallback_policy )',
    )
    .eq('status', 'active')
    .is('resume_at', null)
    .order('last_advanced_at', { ascending: true })
  if (error) throw new Error(error.message)

  let swept = 0
  for (const run of (runs ?? []) as unknown as {
    id: string
    last_advanced_at: string
    block_state: string | null
    flows: PolicyEmbed
    flow_versions: PolicyEmbed
  }[]) {
    // A question has its own deadline.
    if (run.block_state?.startsWith('question:')) continue
    const source = [run.flow_versions, run.flows].flat().find(Boolean)
    const policy = resolveFallbackPolicy(
      (source?.fallback_policy ?? null) as Parameters<typeof resolveFallbackPolicy>[0],
    )
    const ageHours = (now.getTime() - new Date(run.last_advanced_at).getTime()) / 3_600_000
    if (ageHours < policy.on_timeout_hours) continue

    // Guarded, so a late reply that just moved the run is not overwritten.
    const { data: updated } = await db
      .from('flow_runs')
      .update({
        status: 'timed_out',
        ended_at: now.toISOString(),
        end_reason: 'stale_sweep',
      })
      .eq('id', run.id)
      .eq('status', 'active')
      .eq('last_advanced_at', run.last_advanced_at)
      .select('id')
    if (!updated?.length) continue
    await db.from('flow_run_events').insert({
      flow_run_id: run.id,
      event_type: 'timeout',
      payload: {
        age_hours: Math.round(ageHours * 10) / 10,
        policy_hours: policy.on_timeout_hours,
      },
    })
    swept += 1
  }
  return swept
}
