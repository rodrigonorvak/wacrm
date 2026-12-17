import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { parseAreas } from '@/lib/platform-areas'
import { agencyAccountId, requirePlatformOwner } from '@/lib/platform-collaborators'
import { parsePhone, sendInvite } from '@/lib/team-invites'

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

/** Sales staff of the agency's CRM: invited here, with no row in the panel. */
async function isSales(id: string, accountId: string): Promise<boolean> {
  if (!UUID.test(id)) return false
  const admin = supabaseAdmin()
  const [invite, panel, profile] = await Promise.all([
    admin.from('team_invites').select('system').eq('user_id', id).maybeSingle(),
    admin.from('platform_admins').select('user_id').eq('user_id', id).maybeSingle(),
    admin.from('profiles').select('account_id').eq('user_id', id).maybeSingle(),
  ])
  const error = invite.error ?? panel.error ?? profile.error
  if (error) throw error
  return invite.data?.system === 'crm' && !panel.data && profile.data?.account_id === accountId
}

const notFound = () => NextResponse.json({ error: 'Colaborador não encontrado.' }, { status: 404 })

/** Changes the areas, turns the access on or off, or sends a new link to make a password. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { userId: ownerId } = await requirePlatformOwner()
    const { id } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const patch: { areas?: string[]; active?: boolean } = {}
    if (body?.areas !== undefined) {
      const areas = parseAreas(body.areas)
      if (!areas) return NextResponse.json({ error: 'Escolha pelo menos uma área.' }, { status: 400 })
      patch.areas = areas
    }
    if (typeof body?.active === 'boolean') patch.active = body.active
    const invite = body?.invite === true
    if (!invite && Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nada para mudar.' }, { status: 400 })
    }

    const admin = supabaseAdmin()
    const accountId = await agencyAccountId(ownerId)
    const sales = !(await isCollaborator(id))
    if (sales && !(await isSales(id, accountId))) return notFound()
    if (sales && patch.areas) {
      return NextResponse.json({ error: 'A equipe comercial usa só o CRM.' }, { status: 400 })
    }

    if (sales && patch.active !== undefined) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: patch.active ? 'none' : '876000h' })
      if (error) throw error
      const { error: profileError } = await admin
        .from('profiles')
        .update({ access_status: patch.active ? 'approved' : 'suspended' })
        .eq('user_id', id)
      if (profileError) throw profileError
    } else if (Object.keys(patch).length > 0) {
      const { error } = await admin
        .from('platform_admins')
        .update(patch)
        .eq('user_id', id)
        .eq('role', 'collaborator')
      if (error) throw error
    }
    if (!sales && patch.active !== undefined) {
      const { error } = await admin.auth.admin.updateUserById(id, {
        app_metadata: { platform_collaborator: patch.active },
      })
      if (error) console.error('[collaborators] login flag failed:', error.message)
    }
    if (!invite) return NextResponse.json({ ok: true })

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('full_name, email, account_id')
      .eq('user_id', id)
      .maybeSingle()
    if (profileError) throw profileError
    if (!profile || (!sales && profile.account_id)) {
      return NextResponse.json(
        { error: 'Esta pessoa usa a senha do CRM dela. Peça para usar "Esqueci minha senha" no login.' },
        { status: 409 },
      )
    }
    const { data: last, error: lastError } = await admin
      .from('team_invites')
      .select('phone')
      .eq('user_id', id)
      .maybeSingle()
    if (lastError) throw lastError
    const phone = body?.phone === undefined ? ((last?.phone as string | undefined) ?? '') : parsePhone(body.phone)
    if (phone === null) {
      return NextResponse.json({ error: 'Informe um WhatsApp válido, com DDD.' }, { status: 400 })
    }
    const result = await sendInvite(admin, accountId, {
      userId: id,
      system: sales ? 'crm' : 'panel',
      phone,
      name: profile.full_name || profile.email || 'colaborador',
    })
    return NextResponse.json({ email: profile.email, invite: result }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Takes the person out of the panel. Who has a CRM of their own keeps that login. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { userId } = await requirePlatformOwner()
    const { id } = await params
    // Sales staff are only turned off: deleting the login would take their contacts along.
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
