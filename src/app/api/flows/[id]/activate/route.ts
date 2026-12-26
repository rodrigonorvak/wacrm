import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse, serverError } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { loadInstagramConnection } from '@/lib/instagram/connection'
import { loadAiConfig } from '@/lib/ai/config'
import { flowTriggers, triggerColumns } from '@/lib/flows/triggers'
import type { FlowTrigger, FlowTriggerType } from '@/lib/flows/types'
import { COMMENTS_PERMISSION, explainInstagramError, subscribeAccount } from '@/lib/instagram/api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { validateFlowForActivation } from '@/lib/flows/validate'

/**
 * POST /api/flows/[id]/activate
 *
 * Body: { status: 'draft' | 'active' | 'archived' }
 *
 * Activating runs the full validator and refuses on any 'error'
 * severity issue. Drafts and archives are unconditional — users
 * need to be able to save broken-work-in-progress and pause flows
 * without first fixing them.
 *
 * 'active' publishes: it saves an immutable version with exactly what was
 * validated. Calling it on an active flow publishes the new edits. Runs in
 * progress stay on the version they started with.
 *
 * Returns the updated flow on success; on validation failure returns
 * the full issue list so the builder can highlight each problem.
 */

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params

  // Changing status (activate / draft / archive) is a write — the RLS
  // flows_update policy requires `agent`, but the service-role client
  // below bypasses RLS, so enforce the role here (a viewer passes the
  // membership-only ownership check).
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = (await request.json().catch(() => null)) as
    | { status?: 'draft' | 'active' | 'archived' }
    | null
  const status = body?.status
  if (!status || !['draft', 'active', 'archived'].includes(status)) {
    return NextResponse.json(
      { error: "Escolha um status válido: rascunho, ativo ou arquivado" },
      { status: 400 },
    )
  }

  // Ownership via RLS — caller's client.
  const { data: existing } = await ctx.supabase
    .from('flows')
    .select('id')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (!existing) {
    return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
  }

  const admin = supabaseAdmin()

  if (status === 'active') {
    // Re-load with the full payload the validator needs.
    const [{ data: flow }, { data: nodes }] = await Promise.all([
      admin
        .from('flows')
        .select('name, channel, trigger_type, trigger_config, triggers, entry_node_id, fallback_policy')
        .eq('id', id)
        .eq('account_id', ctx.accountId)
        .maybeSingle(),
      admin
        .from('flow_nodes')
        .select('node_key, node_type, config, position_x, position_y')
        .eq('flow_id', id),
    ])
    if (!flow) {
      return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
    }
    const issues = validateFlowForActivation(
      flow as {
        name: string
        channel: 'whatsapp' | 'instagram'
        trigger_type: FlowTriggerType
        trigger_config: Record<string, unknown>
        triggers: FlowTrigger[]
        entry_node_id: string | null
      },
      (nodes ?? []) as Array<{
        node_key: string
        node_type: string
        config: Record<string, unknown>
      }>,
    )
    const blockers = issues.filter((i) => i.severity === 'error')
    if (blockers.length > 0) {
      return NextResponse.json(
        {
          error: 'Não é possível ativar o fluxo. Corrija primeiro os problemas abaixo.',
          issues,
        },
        { status: 422 },
      )
    }
    // "Next post" counts from the first time the flow goes live.
    const now = new Date().toISOString()
    const columns = triggerColumns(flowTriggers(flow as Parameters<typeof flowTriggers>[0]).map((trigger) =>
      trigger.config.posts === 'next' && !trigger.config.since
        ? { ...trigger, config: { ...trigger.config, since: now } }
        : trigger))
    const types = new Set(columns.triggers.map(({ type }) => type))
    const steps = (nodes ?? []) as { node_key: string; node_type: string; config: Record<string, unknown> }[]
    const byIntent = columns.triggers.some(({ config }) => config.mode === 'intent')
    if ((byIntent || steps.some(({ node_type }) => node_type === 'ai')) && !(await loadAiConfig(admin, ctx.accountId))) {
      return NextResponse.json(
        { error: byIntent
          ? 'O gatilho por intenção usa a IA da sua empresa, que está desligada. Ligue em Agentes de IA ou troque por palavras.'
          : 'A etapa de IA usa a IA da sua empresa, que está desligada. Ligue em Agentes de IA ou tire a etapa do fluxo.' },
        { status: 409 },
      )
    }
    const next = [...new Set(steps.filter(({ node_type }) => node_type === 'start_flow').map(({ config }) => String(config.flow_id)))]
    if (next.length > 0) {
      const { data: found, error: nextError } = await admin
        .from('flows').select('id, channel').eq('account_id', ctx.accountId).neq('status', 'archived').in('id', next)
      if (nextError) return serverError(nextError)
      const usable = new Set((found ?? []).filter((other) => other.id !== id && other.channel === flow.channel).map((other) => other.id))
      if (next.some((other) => !usable.has(other))) {
        return NextResponse.json(
          { error: 'O bloco Iniciar automação aponta para uma automação que não existe mais ou que não é deste canal. Escolha outra.' },
          { status: 409 },
        )
      }
    }
    if (flow.channel === 'instagram') {
      const connection = await loadInstagramConnection(ctx.accountId)
      if (!connection?.external_account_id || connection.status === 'reconnect') {
        return NextResponse.json(
          { error: 'O Instagram não está conectado. Conecte em Configurações → Plugins e publique de novo.' },
          { status: 409 },
        )
      }
      if (types.has('instagram_comment') || types.has('instagram_live_comment')) {
        if (!connection.permissions.includes(COMMENTS_PERMISSION)) {
          return NextResponse.json(
            { error: 'A conexão do Instagram não liberou os comentários. Conecte de novo em Configurações → Plugins, com todas as permissões marcadas.' },
            { status: 409 },
          )
        }
        // Accounts connected before this existed do not get comment notices yet.
        // The scheduled reading covers it if Meta refuses.
        await subscribeAccount(connection.external_account_id, decrypt(connection.access_token_enc)).catch((error) => {
          console.warn('[flows] comment notices not turned on:', explainInstagramError(error))
        })
      }
    }
    const { error: triggerError } = await admin
      .from('flows').update(columns).eq('id', id).eq('account_id', ctx.accountId)
    if (triggerError) return serverError(triggerError)
    const { error: publishError } = await admin.rpc('publish_flow_version', {
      p_account_id: ctx.accountId,
      p_flow_id: id,
      p_user_id: ctx.userId,
      p_name: flow.name,
      p_trigger_type: columns.trigger_type,
      p_trigger_config: columns.trigger_config,
      p_triggers: columns.triggers,
      p_entry_node_id: flow.entry_node_id,
      p_fallback_policy: flow.fallback_policy,
      p_nodes: nodes ?? [],
    })
    if (publishError) return serverError(publishError)
    const { data: published, error: readError } = await admin
      .from('flows')
      .select()
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    if (readError) return serverError(readError)
    return NextResponse.json({ flow: published })
  }

  const { data: updated, error } = await admin
    .from('flows')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select()
    .maybeSingle()
  if (error) {
    return serverError(error)
  }
  return NextResponse.json({ flow: updated })
}
