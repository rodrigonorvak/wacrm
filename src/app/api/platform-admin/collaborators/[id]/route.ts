import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { parseAreas } from '@/lib/platform-areas'
import { newPassword, requirePlatformOwner } from '@/lib/platform-collaborators'

type Params = { params: Promise<{ id: string }> }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The role filter keeps owners out of reach of this route. */
async function isCollaborator(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false
  const { data, error } = await supabaseAdmin()
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', id)
    .eq('role', 'collaborator')
    .maybeSingle()
  if (error) throw error
  return !!data
}

const notFound = () => NextResponse.json({ error: 'Colaborador não encontrado.' }, { status: 404 })

/** Changes the areas, turns the access on or off, or makes a new password. */
export async function PATCH(request: Request, { params }: Params) {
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

    if (!(await isCollaborator(id))) return notFound()
    const admin = supabaseAdmin()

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

/** Takes the person out of the panel. Who has a CRM of their own keeps that login. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { userId } = await requirePlatformOwner()
    const { id } = await params
    if (!(await isCollaborator(id))) return notFound()

    const admin = supabaseAdmin()
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('account_id')
      .eq('user_id', id)
      .maybeSingle()
    if (profileError) throw profileError

    // Through the function, so the map's history records it.
    const { data: accounts, error: accountsError } = await admin
      .from('platform_ad_accounts')
      .select('ad_account_id')
      .eq('manager_user_id', id)
    if (accountsError) throw accountsError
    if (accounts && accounts.length > 0) {
      const { error } = await admin.rpc('assign_platform_ad_accounts', {
        p_accounts: accounts.map((account) => account.ad_account_id),
        p_managers: accounts.map(() => null),
        p_changed_by: userId,
      })
      if (error) throw error
    }

    if (profile && !profile.account_id) {
      // The login only existed for the panel; its access row goes with it.
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error) throw error
      return NextResponse.json({ ok: true })
    }

    const { error } = await admin.from('platform_admins').delete().eq('user_id', id).eq('role', 'collaborator')
    if (error) throw error
    const { error: flagError } = await admin.auth.admin.updateUserById(id, {
      app_metadata: { platform_collaborator: false },
    })
    if (flagError) console.error('[collaborators] login flag failed:', flagError.message)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
