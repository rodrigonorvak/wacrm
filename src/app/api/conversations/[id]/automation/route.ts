import { NextResponse } from 'next/server'
import { requireRole, serverError, toErrorResponse } from '@/lib/auth/account'

/**
 * POST /api/conversations/[id]/automation  (agent+)
 *
 * Body: { action: 'resume' | 'hold' }
 *   resume → gives the conversation back to the bot now.
 *   hold   → keeps the bot out until someone resumes or resolves it.
 *
 * Writes through the caller's own client, so RLS also limits it to their
 * company. Who is assigned does not change.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await params
    const body = (await request.json().catch(() => null)) as { action?: unknown } | null
    if (body?.action !== 'resume' && body?.action !== 'hold') {
      return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })
    }
    const { data, error } = await supabase
      .from('conversations')
      .update({ automation_held: body.action === 'hold', automation_paused_until: null })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('automation_held, automation_paused_until')
      .maybeSingle()
    if (error) return serverError(error)
    if (!data) return NextResponse.json({ error: 'Conversa não encontrada' }, { status: 404 })
    return NextResponse.json(data)
  } catch (err) {
    return toErrorResponse(err)
  }
}
