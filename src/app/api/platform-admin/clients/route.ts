import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { randomPassword } from '@/lib/contracts/crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { listInvitedClients } from '@/lib/platform-clients'
import { agencyAccountId, requirePlatformOwner } from '@/lib/platform-collaborators'
import { parsePhone, sendInvite } from '@/lib/team-invites'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NO_STORE = { 'Cache-Control': 'no-store' }

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function GET() {
  try {
    await requirePlatformOwner()
    return NextResponse.json({ clients: await listInvitedClients() }, { headers: NO_STORE })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * Client who did not come through the contract: creates the login and the
 * company, already approved, and sends the link to make a password.
 */
export async function POST(request: Request) {
  try {
    const { userId: ownerId } = await requirePlatformOwner()
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const text = (key: string) => (typeof body?.[key] === 'string' ? (body[key] as string).trim() : '')
    const name = text('name')
    const company = text('company')
    const email = text('email').toLowerCase()
    const phone = parsePhone(body?.phone)
    if (!name || name.length > 120) return fail('Informe o nome.', 400)
    if (!company || company.length > 120) return fail('Informe a empresa.', 400)
    if (!phone) return fail('Informe um WhatsApp válido, com DDD.', 400)
    if (!EMAIL.test(email) || email.length > 254) return fail('Informe um e-mail válido.', 400)

    const admin = supabaseAdmin()
    const agencyId = await agencyAccountId(ownerId)
    const { data, error } = await admin.auth.admin.createUser({
      email,
      // Nobody sees it: the client makes their own from the link.
      password: randomPassword(),
      email_confirm: true,
      user_metadata: { full_name: name, company, phone },
    })
    if (error?.code === 'email_exists') {
      return fail('Este e-mail já tem cadastro no CRM. Veja em Usuários ou, se estiver aguardando, em Pedidos.', 409)
    }
    const userId = data?.user?.id
    if (error || !userId) throw error ?? new Error('o usuário não foi criado')

    let accountId: string | null = null
    try {
      // The signup trigger opens the company and only warns when it fails.
      const { data: signup, error: signupError } = await admin
        .from('account_creation_requests')
        .select('id, account_id')
        .eq('user_id', userId)
        .maybeSingle()
      if (signupError) throw signupError
      if (!signup?.account_id) throw new Error('a empresa do cliente não foi criada')
      accountId = signup.account_id as string
      const { data: approved, error: approveError } = await admin.rpc('approve_account_creation_request', {
        p_request_id: signup.id,
        p_decided_by: ownerId,
      })
      if (approveError || approved !== true) throw approveError ?? new Error('a empresa do cliente não foi aprovada')
      const invite = await sendInvite(admin, agencyId, { userId, system: 'client', phone, name })
      return NextResponse.json({ id: userId, email, invite }, { status: 201, headers: NO_STORE })
    } catch (failure) {
      // Undo, so the e-mail can be used again. The company holds the login: it goes first.
      if (accountId) {
        const { error: undoError } = await admin.from('accounts').delete().eq('id', accountId).eq('owner_user_id', userId)
        if (undoError) console.error('[clients] company not undone:', undoError.message)
      }
      const { error: undoError } = await admin.auth.admin.deleteUser(userId)
      if (undoError) console.error('[clients] login not undone:', undoError.message)
      throw failure
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
