import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { listAdAccounts, metaAdsClient, readBusiness, type AdAccount } from '@/lib/meta-ads'
import {
  loadCrmCompanies,
  loadManagers,
  loadPlatformAds,
  requireAdsOwner,
  requireAdsViewer,
  savePortfolioAccounts,
} from '@/lib/platform-ads'
import { encrypt } from '@/lib/whatsapp/encryption'
import { exchangeSignupCode, getActivePlatformApp } from '@/lib/whatsapp/platform-app'

export const maxDuration = 60

/** Connect button settings (no secrets), portfolios and every ad account. */
export async function GET() {
  try {
    const viewer = await requireAdsViewer()
    const canManage = viewer.role === 'super_admin'
    const [app, ads] = await Promise.all([canManage ? getActivePlatformApp() : null, loadPlatformAds(viewer)])
    const [managers, crmCompanies] = canManage ? await Promise.all([loadManagers(ads.accounts), loadCrmCompanies()]) : [[], []]
    // The owner's portfolios can manage campaigns; the companies' login only reads.
    const configId = app?.ads_manage_config_id || app?.ads_config_id
    return NextResponse.json({
      login:
        app?.app_secret_encrypted && configId
          ? { appId: app.app_id, configId, apiVersion: app.api_version || 'v21.0' }
          : null,
      canManage,
      managers,
      crmCompanies,
      ...ads,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Finishes the Facebook login of one portfolio. */
export async function POST(request: Request) {
  try {
    const { userId } = await requireAdsOwner()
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
    let business: { id: string; name: string | null }
    try {
      token = await exchangeSignupCode(app, body.code)
      const client = metaAdsClient(app, token)
      accounts = await listAdAccounts(client)
      business = await readBusiness(client)
    } catch (err) {
      return NextResponse.json(
        { error: `A Meta recusou a conexão: ${err instanceof Error ? err.message : err}` },
        { status: 400 },
      )
    }
    if (accounts.length === 0) {
      return NextResponse.json(
        { error: 'Nenhuma conta de anúncios foi liberada. Conecte de novo e marque as contas na janela da Meta.' },
        { status: 400 },
      )
    }

    const { data, error } = await supabaseAdmin()
      .from('platform_ads_connections')
      .upsert(
        {
          business_id: business.id,
          business_name: business.name || `Portfólio de ${accounts[0].name}`,
          platform_app_id: app.id,
          access_token_enc: encrypt(token),
          connected_by: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'business_id' },
      )
      .select('id')
      .single()
    if (error) throw error
    await savePortfolioAccounts(data.id as string, accounts)
    return NextResponse.json({ accounts: accounts.length })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAdsOwner()
    const id = new URL(request.url).searchParams.get('connection')
    if (!id) return NextResponse.json({ error: 'connection é obrigatório.' }, { status: 400 })
    const { error } = await supabaseAdmin().from('platform_ads_connections').delete().eq('id', id)
    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
