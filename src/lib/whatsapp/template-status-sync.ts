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
 * Templates belong to a WABA, so after the number moves to another one the
 * rows Meta no longer lists go back to draft instead of looking approved.
 */

const META_API_BASE = 'https://graph.facebook.com/v21.0'
const WAITING = ['PENDING', 'IN_APPEAL']
const PAGE_CAP = 20
const TIMEOUT_MS = 8_000
/** A template just submitted may take a moment to show up in Meta's list. */
const RECENT_SUBMIT_MS = 10 * 60_000
const MISSING_MESSAGE =
  'Este modelo não existe na conta do WhatsApp conectada. Envie de novo para aprovação.'

const nameKey = (name: string, language: string | null | undefined) => `${name}|${language ?? ''}`

interface MetaTemplateStatus {
  id: string
  name?: string
  language?: string
  status: string
  rejected_reason?: string
}

async function fetchStatuses(
  wabaId: string,
  accessToken: string,
): Promise<{ templates: MetaTemplateStatus[]; complete: boolean }> {
  const templates: MetaTemplateStatus[] = []
  let url: string | null =
    `${META_API_BASE}/${encodeURIComponent(wabaId)}/message_templates?limit=100&fields=id,name,language,status,rejected_reason`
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
    if (!Array.isArray(body.data)) throw new Error('Resposta inesperada da Meta.')
    templates.push(...body.data)
    url = body.paging?.next ?? null
  }
  return { templates, complete: url === null }
}

/** Returns how many templates of this account changed status. */
export async function refreshTemplateStatuses(
  db: SupabaseClient,
  accountId: string,
): Promise<number> {
  const { data: rows, error } = await db
    .from('message_templates')
    .select('id, name, language, status, meta_template_id, last_submitted_at')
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

  const { templates, complete } = await fetchStatuses(
    config.waba_id,
    decrypt(config.access_token),
  )
  const byId = new Map(templates.map((t) => [String(t.id), t]))
  const byName = new Map(
    templates.filter((t) => t.name).map((t) => [nameKey(t.name!, t.language), t]),
  )
  let changed = 0
  for (const row of rows) {
    const template =
      byId.get(String(row.meta_template_id)) ?? byName.get(nameKey(row.name, row.language))
    if (!template) {
      const submittedAt = row.last_submitted_at ? Date.parse(row.last_submitted_at) : 0
      if (!complete || Date.now() - submittedAt < RECENT_SUBMIT_MS) continue
      const { error: missingError } = await db
        .from('message_templates')
        .update({
          status: 'DRAFT',
          meta_template_id: null,
          rejection_reason: null,
          submission_error: MISSING_MESSAGE,
        })
        .eq('id', row.id)
        .eq('account_id', accountId)
      if (missingError) throw new Error(missingError.message)
      changed++
      continue
    }
    if (!template.status) continue
    const status = normalizeStatus(template.status)
    const metaTemplateId = String(template.id)
    if (status === row.status && metaTemplateId === String(row.meta_template_id)) continue
    const reason = template.rejected_reason
    const { error: updateError } = await db
      .from('message_templates')
      .update({
        status,
        meta_template_id: metaTemplateId,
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
