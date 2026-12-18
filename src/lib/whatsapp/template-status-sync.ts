import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from './encryption'
import { normalizeStatus } from './template-status-normalize'

/**
 * Pulls template statuses from Meta instead of waiting for the webhook.
 *
 * Meta never sends `message_template_*` events to a number/WABA callback
 * override — only to the app's default callback URL. This CRM is reached
 * through an override, so approvals may never arrive by webhook.
 *
 * Only status fields are written: content and ownership stay as they are.
 */

const META_API_BASE = 'https://graph.facebook.com/v21.0'
const WAITING = ['PENDING', 'IN_APPEAL']
const PAGE_CAP = 20
const TIMEOUT_MS = 8_000

interface MetaTemplateStatus {
  id: string
  status: string
  rejected_reason?: string
}

async function fetchStatuses(
  wabaId: string,
  accessToken: string,
): Promise<Map<string, MetaTemplateStatus>> {
  const found = new Map<string, MetaTemplateStatus>()
  let url: string | null =
    `${META_API_BASE}/${encodeURIComponent(wabaId)}/message_templates?limit=100&fields=id,status,rejected_reason`
  for (let page = 0; url && page < PAGE_CAP; page++) {
    const res: Response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body = (await res.json().catch(() => ({}))) as {
      data?: MetaTemplateStatus[]
      paging?: { next?: string }
      error?: { message?: string }
    }
    if (!res.ok) throw new Error(body.error?.message ?? `Erro da Meta: ${res.status}`)
    for (const template of body.data ?? []) found.set(String(template.id), template)
    url = body.paging?.next ?? null
  }
  return found
}

/** Returns how many templates of this account changed status. */
export async function refreshTemplateStatuses(
  db: SupabaseClient,
  accountId: string,
): Promise<number> {
  const { data: rows, error } = await db
    .from('message_templates')
    .select('id, status, meta_template_id')
    .eq('account_id', accountId)
    .not('meta_template_id', 'is', null)
  if (error) throw new Error(error.message)
  if (!rows?.length) return 0

  const { data: config, error: configError } = await db
    .from('whatsapp_config')
    .select('waba_id, access_token')
    .eq('account_id', accountId)
    .maybeSingle()
  if (configError) throw new Error(configError.message)
  if (!config?.waba_id || !config.access_token) return 0

  const remote = await fetchStatuses(config.waba_id, decrypt(config.access_token))
  let changed = 0
  for (const row of rows) {
    const template = remote.get(String(row.meta_template_id))
    if (!template?.status) continue
    const status = normalizeStatus(template.status)
    if (status === row.status) continue
    const reason = template.rejected_reason
    const { error: updateError } = await db
      .from('message_templates')
      .update({
        status,
        rejection_reason:
          status === 'REJECTED'
            ? reason && reason !== 'NONE' ? reason : 'Rejected by Meta'
            : null,
        submission_error: null,
      })
      .eq('id', row.id)
      .eq('account_id', accountId)
    if (updateError) throw new Error(updateError.message)
    changed++
  }
  return changed
}

/** Scheduled pass: only accounts still waiting for Meta's review. */
export async function refreshWaitingTemplates(db: SupabaseClient): Promise<number> {
  const { data, error } = await db
    .from('message_templates')
    .select('account_id')
    .in('status', WAITING)
    .not('meta_template_id', 'is', null)
  if (error) throw new Error(error.message)
  const accountIds = [...new Set((data ?? []).map((row) => row.account_id as string))]
  const results = await Promise.allSettled(
    accountIds.map((accountId) => refreshTemplateStatuses(db, accountId)),
  )
  let changed = 0
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') changed += result.value
    else {
      console.error(
        '[template-status-sync]',
        accountIds[index],
        result.reason instanceof Error ? result.reason.message : result.reason,
      )
    }
  })
  return changed
}
