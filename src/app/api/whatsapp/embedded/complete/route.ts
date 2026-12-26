import { randomInt } from 'node:crypto'
import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { auditIntegrationChange, requireIntegrationAccess } from '@/lib/auth/integration-access'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { encrypt } from '@/lib/whatsapp/encryption'
import { refreshTemplateStatuses } from '@/lib/whatsapp/template-status-sync'
import { registerPhoneNumber, subscribeWabaToApp, verifyPhoneNumber } from '@/lib/whatsapp/meta-api'
import {
  exchangeSignupCode,
  findSignupPhoneNumber,
  getActivePlatformApp,
  isNumberActive,
  requestCoexistenceSync,
  routeNumberWebhook,
} from '@/lib/whatsapp/platform-app'

/**
 * POST /api/whatsapp/embedded/complete
 * Finishes Embedded Signup: exchanges the code for a token, subscribes the
 * WABA to the platform app and stores the connection for the caller's account.
 */
export async function POST(request: Request) {
  try {
    const access = await requireIntegrationAccess(request)
    const { accountId, userId } = access
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const code = typeof body.code === 'string' ? body.code : ''
    const wabaId = typeof body.waba_id === 'string' ? body.waba_id : ''
    // Meta leaves the number out in coexistence signups.
    let phoneNumberId = typeof body.phone_number_id === 'string' ? body.phone_number_id : ''
    const coexistence = body.coexistence === true

    if (!code || !wabaId) {
      return NextResponse.json(
        { error: 'code e waba_id são obrigatórios.' },
        { status: 400 },
      )
    }

    const app = await getActivePlatformApp()
    if (!app) {
      return NextResponse.json(
        { error: 'Nenhum app Meta ativo foi cadastrado na plataforma.' },
        { status: 400 },
      )
    }

    const admin = supabaseAdmin()
    let accessToken: string
    try {
      accessToken = await exchangeSignupCode(app, code)
    } catch (err) {
      return NextResponse.json(
        { error: `Falha ao obter o token na Meta: ${err instanceof Error ? err.message : err}` },
        { status: 400 },
      )
    }

    if (!phoneNumberId) {
      try {
        phoneNumberId = await findSignupPhoneNumber(app, wabaId, accessToken, coexistence)
      } catch (err) {
        return NextResponse.json(
          { error: `Não foi possível achar o número conectado: ${err instanceof Error ? err.message : err}` },
          { status: 400 },
        )
      }
    }

    const { data: claimed } = await admin
      .from('whatsapp_config')
      .select('account_id')
      .eq('phone_number_id', phoneNumberId)
      .neq('account_id', accountId)
      .maybeSingle()
    if (claimed) {
      return NextResponse.json(
        { error: 'Este número já está conectado a outra conta.' },
        { status: 409 },
      )
    }

    await auditIntegrationChange(access, 'whatsapp_connected', 'whatsapp_config')

    // The webhook signs new contacts with this user, so it has to be someone
    // of the company, never the platform owner.
    let connectionUserId = userId
    if (access.support) {
      const { data: company, error: companyError } = await admin
        .from('accounts')
        .select('owner_user_id')
        .eq('id', accountId)
        .single()
      if (companyError || !company?.owner_user_id) throw companyError ?? new Error('company without owner')
      connectionUserId = company.owner_user_id as string
    }

    let displayPhone: string | null = null
    try {
      const info = await verifyPhoneNumber({ phoneNumberId, accessToken })
      displayPhone = info.display_phone_number ?? null
    } catch (err) {
      console.warn('[embedded] phone verification failed:', err instanceof Error ? err.message : err)
    }

    // A brand-new number cannot send or receive until it is registered.
    // In coexistence the phone app already did it.
    let pin: string | null = null
    let registrationError: string | null = null
    let registeredAt: string | null = null
    if (!coexistence) {
      try {
        if (!(await isNumberActive(app, phoneNumberId, accessToken))) {
          const newPin = String(randomInt(0, 1_000_000)).padStart(6, '0')
          await registerPhoneNumber({ phoneNumberId, accessToken, pin: newPin })
          pin = newPin
        }
        registeredAt = new Date().toISOString()
      } catch (err) {
        registrationError = err instanceof Error ? err.message : String(err)
        console.warn('[embedded] registration failed:', registrationError)
      }
    }

    let subscribedAppsAt: string | null = null
    let webhookError: string | null = null
    try {
      await subscribeWabaToApp({ wabaId, accessToken })
      const origin = new URL(app.redirect_uri || request.url).origin
      await routeNumberWebhook(app, phoneNumberId, accessToken, origin)
      subscribedAppsAt = new Date().toISOString()
    } catch (err) {
      webhookError = err instanceof Error ? err.message : String(err)
      console.warn('[embedded] webhook setup failed:', webhookError)
    }

    const now = new Date().toISOString()
    const row = {
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      access_token: encrypt(accessToken),
      status: 'connected',
      connected_at: now,
      subscribed_apps_at: subscribedAppsAt,
      last_registration_error: registrationError,
      registered_at: registeredAt,
      connection_type: 'embedded',
      coexistence,
      platform_app_id: app.id,
      history_progress: null,
      history_error: null,
      updated_at: now,
    }

    const { data: existing } = await admin
      .from('whatsapp_config')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()

    const { error: saveError } = existing
      ? await admin.from('whatsapp_config').update(row).eq('account_id', accountId)
      : await admin
          .from('whatsapp_config')
          .insert({ account_id: accountId, user_id: connectionUserId, ...row })
    if (saveError) {
      console.error('[embedded] save failed:', saveError)
      return NextResponse.json({ error: 'Não foi possível salvar a conexão.' }, { status: 500 })
    }

    // The number may now sit in another WABA, which has its own templates.
    try {
      await refreshTemplateStatuses(admin, accountId)
    } catch (err) {
      console.warn('[embedded] template refresh failed:', err instanceof Error ? err.message : err)
    }

    let sync: { ok: boolean; error?: string } | null = null
    // Without the webhook the history would be delivered elsewhere and lost.
    if (coexistence && !webhookError) {
      sync = await requestCoexistenceSync(app, phoneNumberId, accessToken)
      if (sync.ok) {
        await admin.from('whatsapp_config').update({ last_sync_at: now }).eq('account_id', accountId)
      }
    }

    return NextResponse.json({
      success: true,
      phone: displayPhone,
      coexistence,
      subscribed: subscribedAppsAt != null,
      webhook_error: webhookError,
      registration_error: registrationError,
      pin,
      sync,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
