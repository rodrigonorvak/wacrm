import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { canUseArea } from '@/lib/platform-areas'
import { emailPhotoUrl } from '@/lib/admin/email-photo'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const platformAdmin = await requirePlatformAdmin()
    if (!canUseArea(platformAdmin, 'results')) {
      return NextResponse.json({ error: 'Acesso restrito ao administrador mestre' }, { status: 403 })
    }

    const { id } = await params
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })
    }

    const admin = supabaseAdmin()
    const { data: account, error: accountError } = await admin
      .from('accounts')
      .select('id, name, owner_user_id, created_at, updated_at, deleted_at')
      .eq('id', id)
      .maybeSingle()
    if (accountError) {
      console.error('[platform-admin/account] lookup failed:', accountError.message)
      return NextResponse.json({ error: 'Não foi possível carregar a conta' }, { status: 500 })
    }
    if (!account) return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })

    const [membersResult, whatsappResult, metaResult, contactsResult, conversationsResult, metaAdsResult] = await Promise.all([
      admin
        .from('profiles')
        .select('user_id, full_name, email, avatar_url, account_role, access_status, created_at')
        .eq('account_id', id)
        .order('created_at', { ascending: true }),
      admin
        .from('whatsapp_config')
        .select('status, connected_at, registered_at, coexistence, last_registration_error')
        .eq('account_id', id)
        .maybeSingle(),
      admin
        .from('meta_integrations')
        .select('source_type, is_active, last_tested_at, last_event_at, last_error')
        .eq('account_id', id)
        .order('created_at', { ascending: true }),
      admin
        .from('contacts')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', id),
      admin
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', id),
      admin
        .from('meta_ads_connections')
        .select('ad_account_name')
        .eq('account_id', id)
        .maybeSingle(),
    ])

    const failedQuery = [membersResult, whatsappResult, metaResult, contactsResult, conversationsResult, metaAdsResult]
      .find((result) => result.error)
    if (failedQuery?.error) {
      console.error('[platform-admin/account] detail query failed:', failedQuery.error.message)
      return NextResponse.json({ error: 'Não foi possível carregar os detalhes da conta' }, { status: 500 })
    }

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        created_at: account.created_at,
        updated_at: account.updated_at,
        deleted_at: account.deleted_at,
        owner_user_id: account.owner_user_id,
        access_status: (membersResult.data ?? []).some((member) => member.access_status === 'suspended')
          ? 'suspended'
          : 'approved',
      },
      members: (membersResult.data ?? []).map((member) => ({
        user_id: member.user_id,
        full_name: member.full_name,
        email: member.email,
        photo_url: emailPhotoUrl(member.email, member.avatar_url),
        role: member.account_role,
        joined_at: member.created_at,
      })),
      integrations: {
        whatsapp: whatsappResult.data
          ? {
              status: whatsappResult.data.status,
              connected_at: whatsappResult.data.connected_at,
              // In coexistence the phone app registers the number, so there is no date.
              registered: whatsappResult.data.coexistence === true || Boolean(whatsappResult.data.registered_at),
              has_error: Boolean(whatsappResult.data.last_registration_error),
            }
          : null,
        meta_ads: metaAdsResult.data ? { ad_account: metaAdsResult.data.ad_account_name } : null,
        meta: (metaResult.data ?? []).map((integration) => ({
          source_type: integration.source_type,
          active: integration.is_active,
          last_tested_at: integration.last_tested_at,
          last_event_at: integration.last_event_at,
          has_error: Boolean(integration.last_error),
        })),
      },
      usage_summary: {
        contacts: contactsResult.count ?? 0,
        conversations: conversationsResult.count ?? 0,
      },
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const platformAdmin = await requirePlatformAdmin()
    if (platformAdmin.role !== 'super_admin') {
      return NextResponse.json({ error: 'Acesso restrito ao administrador mestre' }, { status: 403 })
    }

    const { id } = await params
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })
    }

    const admin = supabaseAdmin()
    const { data: account, error: lookupError } = await admin
      .from('accounts')
      .select('id')
      .eq('id', id)
      .maybeSingle()
    if (lookupError) {
      console.error('[platform-admin/account] deletion lookup failed:', lookupError.message)
      return NextResponse.json({ error: 'Não foi possível carregar a conta' }, { status: 500 })
    }
    if (!account) return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })

    const { error: accountError } = await admin
      .from('accounts')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
    if (accountError) {
      console.error('[platform-admin/account] deletion failed:', accountError.message)
      return NextResponse.json({ error: 'Não foi possível excluir a conta' }, { status: 500 })
    }

    const { error } = await admin
      .from('profiles')
      .update({ access_status: 'deleted' })
      .eq('account_id', id)
    if (error) {
      console.error('[platform-admin/account] profile revocation failed:', error.message)
      return NextResponse.json({ error: 'Não foi possível revogar o acesso da conta' }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const platformAdmin = await requirePlatformAdmin()
    if (platformAdmin.role !== 'super_admin') {
      return NextResponse.json({ error: 'Acesso restrito ao administrador mestre' }, { status: 403 })
    }

    const { id } = await params
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 })
    }
    const body = (await request.json()) as { action?: unknown }
    if (body.action !== 'suspend' && body.action !== 'reactivate') {
      return NextResponse.json({ error: 'Ação inválida para a conta' }, { status: 400 })
    }

    const accessStatus = body.action === 'suspend' ? 'suspended' : 'approved'
    const admin = supabaseAdmin()
    const { error: profileError } = await admin
      .from('profiles')
      .update({ access_status: accessStatus })
      .eq('account_id', id)
    if (profileError) {
      console.error('[platform-admin/account] account status update failed:', profileError.message)
      return NextResponse.json({ error: 'Não foi possível atualizar o acesso da conta' }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}
