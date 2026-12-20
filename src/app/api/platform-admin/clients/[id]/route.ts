import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { agencyAccountId, requirePlatformOwner } from '@/lib/platform-collaborators'
import { parsePhone, sendInvite } from '@/lib/team-invites'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

/** Sends a new link to make a password, only while the client never got in. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId: ownerId } = await requirePlatformOwner()
    const { id } = await params
    if (!UUID.test(id)) return fail('Cliente não encontrado.', 404)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const phone = parsePhone(body?.phone)
    if (!phone) return fail('Informe um WhatsApp válido, com DDD.', 400)

    const admin = supabaseAdmin()
    const [invite, profile, user] = await Promise.all([
      admin.from('team_invites').select('system, used_at').eq('user_id', id).maybeSingle(),
      admin.from('profiles').select('full_name, email').eq('user_id', id).maybeSingle(),
      admin.auth.admin.getUserById(id),
    ])
    const error = invite.error ?? profile.error
    if (error) throw error
    if (invite.data?.system !== 'client' || !profile.data || !user.data.user) return fail('Cliente não encontrado.', 404)
    if (invite.data.used_at || user.data.user.last_sign_in_at) {
      return fail('Este cliente já tem senha. Peça para usar "Esqueci minha senha" no login.', 409)
    }
    const result = await sendInvite(admin, await agencyAccountId(ownerId), {
      userId: id,
      system: 'client',
      phone,
      name: profile.data.full_name || profile.data.email || 'cliente',
    })
    return NextResponse.json(
      { id, email: profile.data.email, invite: result },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
