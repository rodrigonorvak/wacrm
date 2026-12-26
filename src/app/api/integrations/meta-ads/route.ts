import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { auditIntegrationChange, requireIntegrationAccess } from '@/lib/auth/integration-access'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { encrypt } from '@/lib/whatsapp/encryption'
import { exchangeSignupCode, getActivePlatformApp } from '@/lib/whatsapp/platform-app'
import { listAdAccounts, loadAdsConnection, metaAdsClient, readTokenUser, type AdAccount } from '@/lib/meta-ads'

/** Connect button settings (no secrets) and the current connection. */
export async function GET(request: Request) {
  try {
    const { accountId } = await requireIntegrationAccess(request)
    const [app, { data, error }] = await Promise.all([
      getActivePlatformApp(),
      supabaseAdmin()
        .from('meta_ads_connections')
        .select('ad_account_id, ad_account_name, currency')
        .eq('account_id', accountId)
        .maybeSingle(),
    ])
    if (error) throw error
    const ready = !!app?.ads_config_id && !!app.app_secret_encrypted
    return NextResponse.json({
      available: ready,
      ...(ready && app
        ? { appId: app.app_id, configId: app.ads_config_id, apiVersion: app.api_version || 'v21.0' }
        : {}),
      connection: data ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Finishes the Facebook login: stores the token and lists the ad accounts. */
export async function POST(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    const { accountId, userId } = access
    const body = (await request.json().catch(() => ({}))) as { code?: unknown }
    if (typeof body.code !== 'string' || !body.code) {
      return NextResponse.json({ error: 'code é obrigatório.' }, { status: 400 })
    }
    const app = await getActivePlatformApp()
    if (!app) {
      return NextResponse.json({ error: 'Nenhum app Meta ativo foi cadastrado na plataforma.' }, { status: 400 })
    }

    let token: string
    let accounts: AdAccount[]
    let metaUserId: string | null
    try {
      token = await exchangeSignupCode(app, body.code)
      const client = metaAdsClient(app, token)
      accounts = await listAdAccounts(client)
      metaUserId = await readTokenUser(client)
    } catch (err) {
      return NextResponse.json(
        { error: `A Meta recusou a conexão: ${err instanceof Error ? err.message : err}` },
        { status: 400 },
      )
    }
    if (accounts.length === 0) {
      return NextResponse.json(
        { error: 'Nenhuma conta de anúncios foi liberada. Conecte de novo e marque a conta na janela da Meta.' },
        { status: 400 },
      )
    }

    await auditIntegrationChange(access, 'meta_ads_connected', 'meta_ads_connections')
    const admin = supabaseAdmin()
    const { data: previous } = await admin
      .from('meta_ads_connections')
      .select('ad_account_id')
      .eq('account_id', accountId)
      .maybeSingle()
    const selected =
      accounts.find((account) => account.id === previous?.ad_account_id) ??
      (accounts.length === 1 ? accounts[0] : null)
    const { error } = await admin.from('meta_ads_connections').upsert({
      account_id: accountId,
      platform_app_id: app.id,
      access_token_enc: encrypt(token),
      meta_user_id: metaUserId,
      ad_account_id: selected?.id ?? null,
      ad_account_name: selected?.name ?? null,
      currency: selected?.currency ?? null,
      connected_by: userId,
      updated_at: new Date().toISOString(),
    })
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Picks which ad account the CRM shows. */
export async function PATCH(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    const { accountId } = access
    const body = (await request.json().catch(() => ({}))) as { ad_account_id?: unknown }
    const loaded = await loadAdsConnection(accountId)
    if (!loaded) return NextResponse.json({ error: 'Conecte o Meta Ads primeiro.' }, { status: 404 })
    let accounts: AdAccount[]
    try {
      accounts = await listAdAccounts(loaded.client)
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Falha na Meta.' }, { status: 502 })
    }
    const selected = accounts.find((account) => account.id === body.ad_account_id)
    if (!selected) return NextResponse.json({ error: 'Conta de anúncios não encontrada.' }, { status: 400 })
    await auditIntegrationChange(access, 'meta_ads_account_chosen', 'meta_ads_connections')
    const { error } = await supabaseAdmin()
      .from('meta_ads_connections')
      .update({
        ad_account_id: selected.id,
        ad_account_name: selected.name,
        currency: selected.currency,
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    const { accountId } = access
    await auditIntegrationChange(access, 'meta_ads_disconnected', 'meta_ads_connections')
    const { error } = await supabaseAdmin().from('meta_ads_connections').delete().eq('account_id', accountId)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
