import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { parseAreas } from '@/lib/platform-areas'
import { listCollaborators, newPassword, requirePlatformOwner } from '@/lib/platform-collaborators'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET() {
  try {
    await requirePlatformOwner()
    return NextResponse.json({ collaborators: await listCollaborators() }, { headers: NO_STORE })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** New person: creates the login. Someone who already uses the CRM keeps theirs. */
export async function POST(request: Request) {
  try {
    await requirePlatformOwner()
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const areas = parseAreas(body?.areas)
    if (!name || name.length > 120) return NextResponse.json({ error: 'Informe o nome.' }, { status: 400 })
    if (!EMAIL.test(email) || email.length > 254) {
      return NextResponse.json({ error: 'Informe um e-mail válido.' }, { status: 400 })
    }
    if (!areas) return NextResponse.json({ error: 'Escolha pelo menos uma área.' }, { status: 400 })

    const admin = supabaseAdmin()
    const password = newPassword()
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
      app_metadata: { platform_collaborator: true },
    })

    let userId = data?.user?.id
    const existing = error?.code === 'email_exists'
    if (existing) {
      const { data: profile, error: lookupError } = await admin
        .from('profiles')
        .select('user_id, access_status')
        .eq('email', email)
        .maybeSingle()
      if (lookupError) throw lookupError
      if (!profile) {
        return NextResponse.json({ error: 'Este e-mail já tem login, mas sem perfil no CRM.' }, { status: 409 })
      }
      if (profile.access_status !== 'approved') {
        return NextResponse.json(
          { error: 'Este e-mail já tem cadastro no CRM, mas sem acesso liberado. Libere o acesso dele antes.' },
          { status: 409 },
        )
      }
      userId = profile.user_id as string
    } else if (error || !userId) {
      throw error ?? new Error('createUser returned no user')
    } else {
      // The signup trigger only warns when it fails.
      const { data: profile } = await admin
        .from('profiles')
        .select('user_id, account_id')
        .eq('user_id', userId)
        .maybeSingle()
      if (!profile || profile.account_id) {
        await admin.auth.admin.deleteUser(userId)
        throw new Error('collaborator profile was not created')
      }
    }

    const { error: insertError } = await admin
      .from('platform_admins')
      .insert({ user_id: userId, role: 'collaborator', areas, active: true })
    if (insertError) {
      if (!existing) await admin.auth.admin.deleteUser(userId)
      if (insertError.code === '23505') {
        return NextResponse.json({ error: 'Esta pessoa já faz parte do painel.' }, { status: 409 })
      }
      throw insertError
    }
    if (existing) {
      const { error: flagError } = await admin.auth.admin.updateUserById(userId, {
        app_metadata: { platform_collaborator: true },
      })
      // Access already works; only the shortcut after the login is missing.
      if (flagError) console.error('[collaborators] login flag failed:', flagError.message)
    }
    return NextResponse.json({ email, password: existing ? null : password }, { status: 201, headers: NO_STORE })
  } catch (err) {
    return toErrorResponse(err)
  }
}
