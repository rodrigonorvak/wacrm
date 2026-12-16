import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { MetaAppRow } from '@/lib/meta-apps'

/** The active platform Meta app used for Embedded Signup. */
export async function getActivePlatformApp(): Promise<MetaAppRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('platform_meta_apps')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[platform-app] lookup failed:', error.message)
    return null
  }
  return (data as MetaAppRow | null) ?? null
}

async function activeApps(): Promise<MetaAppRow[]> {
  const { data } = await supabaseAdmin()
    .from('platform_meta_apps')
    .select('*')
    .eq('active', true)
  return (data as MetaAppRow[] | null) ?? []
}

/** Decrypted App Secrets of all active platform apps (webhook signatures). */
export async function loadPlatformAppSecrets(): Promise<string[]> {
  const secrets: string[] = []
  for (const app of await activeApps()) {
    if (!app.app_secret_encrypted) continue
    try {
      secrets.push(decrypt(app.app_secret_encrypted))
    } catch {
      // wrong key / malformed — ignore this app
    }
  }
  return secrets
}

/** True when the token matches the verify token of an active platform app. */
export async function matchesPlatformVerifyToken(token: string): Promise<boolean> {
  return (await activeApps()).some((a) => a.webhook_verify_token === token)
}

export function appApiBase(app: Pick<MetaAppRow, 'api_version'>): string {
  return `https://graph.facebook.com/${app.api_version || 'v21.0'}`
}

/** Exchanges the Embedded Signup `code` for a business access token. */
export async function exchangeSignupCode(
  app: MetaAppRow,
  code: string,
): Promise<string> {
  if (!app.app_secret_encrypted) {
    throw new Error('O app da plataforma não tem App Secret cadastrado.')
  }
  const params = new URLSearchParams({
    client_id: app.app_id,
    client_secret: decrypt(app.app_secret_encrypted),
    code,
  })
  const res = await fetch(`${appApiBase(app)}/oauth/access_token?${params}`)
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string
    error?: { message?: string }
  }
  if (!res.ok || !data.access_token) {
    throw new Error(data.error?.message ?? `Erro da Meta: ${res.status}`)
  }
  return data.access_token
}

/**
 * Coexistence signups return only the WABA, so the number is read from it.
 * Throws when it is not clear which number was connected.
 */
export async function findSignupPhoneNumber(
  app: Pick<MetaAppRow, 'api_version'>,
  wabaId: string,
  accessToken: string,
  coexistence: boolean,
): Promise<string> {
  const res = await fetch(
    `${appApiBase(app)}/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,is_on_biz_app&limit=100`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  const data = (await res.json().catch(() => ({}))) as {
    data?: { id: string; is_on_biz_app?: boolean }[]
    error?: { message?: string }
  }
  if (!res.ok) throw new Error(data.error?.message ?? `Erro da Meta: ${res.status}`)
  const numbers = data.data ?? []
  const onApp = numbers.filter((number) => number.is_on_biz_app)
  const candidates = coexistence && onApp.length > 0 ? onApp : numbers
  if (candidates.length === 0) throw new Error('A conta do WhatsApp não tem nenhum número.')
  if (candidates.length > 1) {
    throw new Error('A conta tem mais de um número. Conecte em Configurações → WhatsApp, informando o ID do número.')
  }
  return candidates[0].id
}

/**
 * Sends the webhooks of this number to this CRM. The Meta app may be shared
 * with another system, so its default callback URL must stay untouched.
 */
export async function routeNumberWebhook(
  app: Pick<MetaAppRow, 'api_version' | 'webhook_verify_token'>,
  phoneNumberId: string,
  accessToken: string,
  origin: string,
): Promise<void> {
  if (!app.webhook_verify_token) {
    throw new Error('O app da plataforma não tem verify token do webhook.')
  }
  const res = await fetch(`${appApiBase(app)}/${encodeURIComponent(phoneNumberId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      webhook_configuration: {
        override_callback_uri: `${origin}/api/whatsapp/webhook`,
        verify_token: app.webhook_verify_token,
      },
    }),
  })
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean
    error?: { message?: string }
  }
  if (!res.ok || data.success === false) {
    throw new Error(data.error?.message ?? `Erro da Meta: ${res.status}`)
  }
}

/** True when the number is already active on Meta's Cloud API. */
export async function isNumberActive(
  app: Pick<MetaAppRow, 'api_version'>,
  phoneNumberId: string,
  accessToken: string,
): Promise<boolean> {
  const res = await fetch(
    `${appApiBase(app)}/${encodeURIComponent(phoneNumberId)}?fields=platform_type,status`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  const data = (await res.json().catch(() => ({}))) as {
    platform_type?: string
    status?: string
    error?: { message?: string }
  }
  if (!res.ok) throw new Error(data.error?.message ?? `Erro da Meta: ${res.status}`)
  return data.platform_type === 'CLOUD_API' && data.status === 'CONNECTED'
}

/**
 * Points a manually connected number at this CRM. The platform verify token
 * and App Secret only work when the token was generated by the platform app.
 */
export async function routeManualNumber(
  app: MetaAppRow,
  phoneNumberId: string,
  accessToken: string,
  origin: string,
): Promise<void> {
  const res = await fetch(`${appApiBase(app)}/app?fields=id`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } }
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message ?? `Erro da Meta: ${res.status}`)
  }
  if (data.id !== app.app_id) {
    throw new Error(`o token foi gerado em outro app da Meta. Gere o token no app ${app.name}.`)
  }
  await routeNumberWebhook(app, phoneNumberId, accessToken, origin)
}

/**
 * Coexistence: asks Meta to push contacts and history to the webhook.
 * Meta only allows this in the first 24h after onboarding; best effort.
 */
export async function requestCoexistenceSync(
  app: MetaAppRow,
  phoneNumberId: string,
  accessToken: string,
): Promise<{ ok: boolean; error?: string }> {
  let ok = true
  let error: string | undefined
  for (const syncType of ['smb_app_state_sync', 'history']) {
    try {
      const res = await fetch(`${appApiBase(app)}/${phoneNumberId}/smb_app_data`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: syncType }),
      })
      if (!res.ok) {
        ok = false
        const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
        error = data.error?.message ?? `HTTP ${res.status}`
      }
    } catch (e) {
      ok = false
      error = e instanceof Error ? e.message : String(e)
    }
  }
  return { ok, error }
}
