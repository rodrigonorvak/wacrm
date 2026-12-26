import { serverError } from '@/lib/auth/account'
import { isCronRequest } from '@/lib/auth/cron'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { resumePendingExecution } from '@/lib/automations/engine'
import type { AutomationContext } from '@/lib/automations/engine'
import { dispatchScheduledMessages } from '@/lib/whatsapp/scheduled-dispatch'
import { sweepAllLeadSilence } from '@/lib/automations/lead-silence'

/**
 * Drain due `automation_pending_executions` rows. Meant to be hit
 * on a schedule (the database scheduler, migration 116, or an external
 * pinger) — see `isCronRequest` for the accepted secrets.
 *
 * The claim step (status = 'running') serves as a simple lock so
 * overlapping invocations don't double-process rows. Best-effort
 * only; expensive SELECT ... FOR UPDATE is avoided in favor of a
 * two-step UPDATE-by-id.
 */
export async function GET(request: Request) {
  if (!(await isCronRequest(request, supabaseAdmin))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const { data: remindersProcessed, error: reminderError } = await admin.rpc(
    'dispatch_due_deal_reminders',
  )
  if (reminderError) {
    return serverError(reminderError)
  }
  const reminderCount = Number(remindersProcessed ?? 0)

  const { data: due, error } = await admin
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(50)

  if (error) return serverError(error)
  let processed = 0
  for (const row of due ?? []) {
    const { data: claim } = await admin
      .from('automation_pending_executions')
      .update({ status: 'running' })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    if (!claim) continue

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      context: (row.context as AutomationContext) ?? {},
    })
    processed++
  }

  let silenceMoved = 0
  try {
    silenceMoved = await sweepAllLeadSilence(admin)
  } catch (error) {
    console.error('[lead-silence] cron failed:', error)
  }

  let followUpNotified = 0
  try {
    const { data: followUpCount, error: followUpError } = await admin.rpc(
      'dispatch_follow_up_due_notifications',
    )
    if (followUpError) console.error('[follow-up] cron failed:', followUpError.message)
    else followUpNotified = Number(followUpCount ?? 0)
  } catch (error) {
    console.error('[follow-up] cron failed:', error)
  }

  try {
    const scheduledMessagesProcessed = await dispatchScheduledMessages(admin)
    return NextResponse.json({
      processed,
      reminders_processed: reminderCount,
      scheduled_messages_processed: scheduledMessagesProcessed,
      silence_moved: silenceMoved,
      follow_up_notified: followUpNotified,
    })
  } catch (error) {
    console.error('[scheduled-whatsapp] cron failed:', error)
    return NextResponse.json({ error: 'scheduled message processing failed', processed, reminders_processed: reminderCount }, { status: 500 })
  }
}
