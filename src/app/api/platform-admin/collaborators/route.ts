import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { randomPassword } from '@/lib/contracts/crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { parseAreas } from '@/lib/platform-areas'
import { agencyAccountId, listCollaborators, requirePlatformOwner } from '@/lib/platform-collaborators'
import { parsePhone, sendInvite } from '@/lib/team-invites'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NO_STORE = { 'Cache-Control': 'no-store' }

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function GET() {
  try {
    await requirePlatformOwner()
    return NextResponse.json({ collaborators: await listCollaborators() }, { headers: NO_STORE })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * New person: creates the login and sends the link to make a password.
 * Sales staff join the agency's CRM; the others get areas of the panel.
 * Someone who already uses the CRM keeps the login and password.
 */
export async function POST(request: Request) {
  try {
    const { userId: ownerId } = await requirePlatformOwner()
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const phone = parsePhone(body?.phone)
    const system = body?.system === 'crm' ? 'crm' : 'panel'
    const areas = system === 'panel' ? parseAreas(body?.areas) : []
    if (!name || name.length > 120) return fail('Informe o nome.', 400)
    if (!phone) return fail('Informe um WhatsApp válido, com DDD.', 400)
    if (!EMAIL.test(email) || email.length > 254) return fail('Informe um e-mail válido.', 400)
    if (!areas) return fail('Escolha pelo menos uma área.', 400)

    const admin = supabaseAdmin()
    const accountId = await agencyAccountId(ownerId)
    const { data, error } = await admin.auth.admin.createUser({
      email,
      // Nobody sees it: the person makes their own from the link.
      password: randomPassword(),
      email_confirm: true,
      user_metadata: { full_name: name },
      app_metadata:
        system === 'crm'
          ? { member_provisioning_account_id: accountId, member_provisioning_role: 'agent' }
          : { platform_collaborator: true },
    })

    let userId = data?.user?.id
    const existing = error?.code === 'email_exists'
    if (existing) {
      if (system === 'crm') return fail('Já existe um usuário com este e-mail.', 409)
      const { data: profile, error: lookupError } = await admin
        .from('profiles')
        .select('user_id, access_status')
        .eq('email', email)
        .maybeSingle()
      if (lookupError) throw lookupError
      if (!profile) return fail('Este e-mail já tem login, mas sem perfil no CRM.', 409)
      if (profile.access_status !== 'approved') {
        return fail('Este e-mail já tem cadastro no CRM, mas sem acesso liberado. Libere o acesso dele antes.', 409)
      }
      userId = profile.user_id as string
    } else if (error || !userId) {
      throw error ?? new Error('o usuário não foi criado')
    } else {
      // The signup trigger only warns when it fails.
      const { data: profile } = await admin
        .from('profiles')
        .select('user_id, account_id')
        .eq('user_id', userId)
        .maybeSingle()
      if (!profile || profile.account_id !== (system === 'crm' ? accountId : null)) {
        await admin.auth.admin.deleteUser(userId)
        throw new Error('o perfil do colaborador não foi criado')
      }
    }

    if (system === 'panel') {
      const { error: insertError } = await admin
        .from('platform_admins')
        .insert({ user_id: userId, role: 'collaborator', areas, active: true })
      if (insertError) {
        if (!existing) await admin.auth.admin.deleteUser(userId)
        if (insertError.code === '23505') return fail('Esta pessoa já faz parte do painel.', 409)
        throw insertError
      }
    }
    if (existing) {
      const { error: flagError } = await admin.auth.admin.updateUserById(userId, {
        app_metadata: { platform_collaborator: true },
      })
      // Access already works; only the shortcut after the login is missing.
      if (flagError) console.error('[collaborators] login flag failed:', flagError.message)
      return NextResponse.json({ id: userId, email, invite: null }, { status: 201, headers: NO_STORE })
    }

    try {
      const invite = await sendInvite(admin, accountId, { userId, system, phone, name })
      return NextResponse.json({ id: userId, email, invite }, { status: 201, headers: NO_STORE })
    } catch (failure) {
      // Without the link nobody could get in: undo, so the e-mail can be used again.
      await admin.auth.admin.deleteUser(userId)
      throw failure
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
