import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { parseAreas } from '@/lib/platform-areas'
import { newPassword, requirePlatformOwner } from '@/lib/platform-collaborators'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Changes the areas, turns the access on or off, or makes a new password. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePlatformOwner()
    const { id } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const patch: { areas?: string[]; active?: boolean } = {}
    if (body?.areas !== undefined) {
      const areas = parseAreas(body.areas)
      if (!areas) return NextResponse.json({ error: 'Escolha pelo menos uma área.' }, { status: 400 })
      patch.areas = areas
    }
    if (typeof body?.active === 'boolean') patch.active = body.active
    const resetPassword = body?.new_password === true
    if (!resetPassword && Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
    }

    // The role filter keeps owners out of reach of this route.
    const admin = supabaseAdmin()
    const { data: found, error: findError } = UUID.test(id)
      ? await admin
          .from('platform_admins')
          .select('user_id')
          .eq('user_id', id)
          .eq('role', 'collaborator')
          .maybeSingle()
      : { data: null, error: null }
    if (findError) throw findError
    if (!found) return NextResponse.json({ error: 'Colaborador não encontrado.' }, { status: 404 })

    if (Object.keys(patch).length > 0) {
      const { error } = await admin
        .from('platform_admins')
        .update(patch)
        .eq('user_id', id)
        .eq('role', 'collaborator')
      if (error) throw error
    }
    if (patch.active !== undefined) {
      const { error } = await admin.auth.admin.updateUserById(id, {
        app_metadata: { platform_collaborator: patch.active },
      })
      if (error) console.error('[collaborators] login flag failed:', error.message)
    }
    if (!resetPassword) return NextResponse.json({ ok: true })

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('email, account_id')
      .eq('user_id', id)
      .maybeSingle()
    if (profileError) throw profileError
    if (!profile || profile.account_id) {
      return NextResponse.json(
        { error: 'Esta pessoa usa a senha do CRM dela. Peça para usar "Esqueci minha senha" no login.' },
        { status: 409 },
      )
    }
    const password = newPassword()
    const { error } = await admin.auth.admin.updateUserById(id, { password })
    if (error) throw error
    return NextResponse.json({ email: profile.email, password }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return toErrorResponse(err)
  }
}
