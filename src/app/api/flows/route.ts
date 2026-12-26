import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireRole, toErrorResponse, serverError } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { loadInstagramConnection } from '@/lib/instagram/connection'
import { getFlowTemplate } from '@/lib/flows/templates'
import { flowTriggers, readTriggers, triggerColumns } from '@/lib/flows/triggers'
import type { FlowTriggerType } from '@/lib/flows/types'

/**
 * GET /api/flows — list the caller's flows.
 * POST /api/flows — create a new (draft) flow.
 *
 * Available to every authenticated user. The previous per-account
 * beta gate was removed when Flows went to soft-GA; the UI still
 * shows a "Beta" label so users know the surface is young, but the
 * routes themselves are open.
 */

async function requireUser(): Promise<
  | { ok: true; userId: string; supabase: Awaited<ReturnType<typeof createClient>> }
  | { ok: false; status: number; body: { error: string } }
> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return { ok: false, status: 401, body: { error: 'Não autorizado' } }
  }
  return { ok: true, userId: user.id, supabase }
}

/** Only how the channel stands: people who create flows may not manage connections. */
async function instagramStatus(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<'connected' | 'reconnect' | 'off'> {
  try {
    const { data: profile } = await supabase
      .from('profiles').select('account_id').eq('user_id', userId).single()
    if (!profile?.account_id) return 'off'
    const connection = await loadInstagramConnection(profile.account_id)
    if (!connection?.external_account_id) return 'off'
    return connection.status === 'reconnect' ? 'reconnect' : 'connected'
  } catch (error) {
    console.error('[flows] Instagram status:', (error as { message?: string })?.message ?? error)
    return 'off'
  }
}

export async function GET() {
  const guard = await requireUser()
  if (!guard.ok) {
    return NextResponse.json(guard.body, { status: guard.status })
  }
  const { supabase, userId } = guard

  const [{ data, error }, instagram] = await Promise.all([
    supabase.from('flows').select('*').order('created_at', { ascending: false }),
    instagramStatus(supabase, userId),
  ])
  if (error) {
    return serverError(error)
  }
  return NextResponse.json({ flows: data ?? [], instagram })
}

export async function POST(request: Request) {
  // Creating a flow is a write — the RLS flows_insert policy requires
  // `agent`, but this route inserts via the service-role client which
  // bypasses RLS, so the role must be enforced here.
  try {
    await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const guard = await requireUser()
  if (!guard.ok) {
    return NextResponse.json(guard.body, { status: guard.status })
  }
  const { userId, supabase } = guard

  // Resolve the caller's account_id — `flows.account_id` is NOT NULL
  // post-017, so an INSERT without it trips the not-null constraint
  // even though the admin client below bypasses RLS.
  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', userId)
    .single()
  const accountId = profile?.account_id as string | undefined
  if (!accountId) {
    return NextResponse.json(
      { error: 'Seu perfil não está vinculado a uma conta.' },
      { status: 403 },
    )
  }

  const body = (await request.json().catch(() => null)) as
    | {
        name?: string
        /** Fixed for the life of the flow. WhatsApp when missing. */
        channel?: 'whatsapp' | 'instagram'
        description?: string | null
        triggers?: unknown
        trigger_type?: FlowTriggerType
        trigger_config?: Record<string, unknown>
        /**
         * If set, clone the matching template's name + trigger +
         * entry_node_id + nodes[] into a fresh draft for this user.
         * `name` from the body overrides the template default if
         * provided.
         */
        template_slug?: string
      }
    | null
  if (!body) {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
  }

  const channel = body.channel ?? 'whatsapp'
  if (channel !== 'whatsapp' && channel !== 'instagram') {
    return NextResponse.json({ error: 'Os fluxos deste canal ainda não estão disponíveis.' }, { status: 400 })
  }

  const admin = supabaseAdmin()

  // -------- Template clone path --------
  if (body.template_slug) {
    const template = getFlowTemplate(body.template_slug, channel)
    if (!template) {
      return NextResponse.json(
        { error: `Modelo desconhecido: "${body.template_slug}"` },
        { status: 400 },
      )
    }
    const { data: flow, error: flowErr } = await admin
      .from('flows')
      .insert({
        user_id: userId,
        account_id: accountId,
        channel,
        name: body.name?.trim() || template.name,
        description: template.description,
        status: 'draft',
        ...triggerColumns(flowTriggers({
          trigger_type: template.trigger_type,
          trigger_config: template.trigger_config as Record<string, unknown>,
        })),
        entry_node_id: template.entry_node_id,
      })
      .select()
      .single()
    if (flowErr || !flow) {
      return NextResponse.json(
        { error: flowErr?.message ?? 'falha ao salvar o fluxo' },
        { status: 500 },
      )
    }
    if (template.nodes.length > 0) {
      const { error: nodesErr } = await admin.from('flow_nodes').insert(
        template.nodes.map((n) => ({
          flow_id: flow.id,
          node_key: n.node_key,
          node_type: n.node_type,
          config: n.config,
        })),
      )
      if (nodesErr) {
        // Roll back the parent flow so a half-cloned template doesn't
        // sit as an empty draft. CASCADE on flow_id removes the
        // (probably zero) nodes too.
        await admin.from('flows').delete().eq('id', flow.id)
        return NextResponse.json(
          { error: nodesErr.message },
          { status: 500 },
        )
      }
    }
    return NextResponse.json({ flow }, { status: 201 })
  }

  // -------- Plain (empty) create path --------
  if (!body.name?.trim()) {
    return NextResponse.json({ error: 'Informe o nome' }, { status: 400 })
  }
  const columns = readTriggers({ ...body, trigger_type: body.trigger_type ?? 'keyword' }, channel)
  if (!columns) {
    return NextResponse.json({ error: 'Esse gatilho não existe neste canal.' }, { status: 400 })
  }

  const { data, error } = await admin
    .from('flows')
    .insert({
      user_id: userId,
      account_id: accountId,
      channel,
      name: body.name.trim(),
      description: body.description ?? null,
      status: 'draft',
      ...columns,
      entry_node_id: 'start',
    })
    .select()
    .single()
  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? 'falha ao salvar' },
      { status: 500 },
    )
  }
  // The board opens on the "Quando…" block, ready to be connected.
  const { error: startError } = await admin
    .from('flow_nodes')
    .insert({ flow_id: data.id, node_key: 'start', node_type: 'start', config: { next_node_key: '' } })
  if (startError) {
    await admin.from('flows').delete().eq('id', data.id)
    return serverError(startError)
  }
  return NextResponse.json({ flow: data }, { status: 201 })
}
