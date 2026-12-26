import { decrypt } from '@/lib/whatsapp/encryption'
import type { MetaAppRow } from '@/lib/meta-apps'

/** Unified login is documented from this version on. */
export const INSTAGRAM_API_VERSION = 'v27.0'
const GRAPH = `https://graph.facebook.com/${INSTAGRAM_API_VERSION}`
const TIMEOUT_MS = 15_000

/** Without these two the Inbox cannot work. */
export const REQUIRED_PERMISSIONS = ['instagram_basic', 'instagram_manage_messages'] as const
/** To answer comments. Asked for in the same login. */
export const COMMENTS_PERMISSION = 'instagram_manage_comments'
/** Notices turned on for each connected account. */
export const SUBSCRIBED_FIELDS = [
  'messages', 'message_reactions', 'messaging_postbacks', 'messaging_referral', 'messaging_seen',
] as const

export class InstagramApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null,
    readonly subcode: number | null = null,
    readonly status = 0,
  ) {
    super(message)
    this.name = 'InstagramApiError'
  }

  /** The access ended: trying again never works, the company has to reconnect. */
  get needsReconnect(): boolean {
    return this.code === 190 || this.code === 102
  }

  /** Meta had a problem or asked to slow down: the same call may work later. */
  get temporary(): boolean {
    return this.code === null
      ? this.status === 0 || this.status >= 500
      : [1, 2, 4, 17, 32, 613].includes(this.code)
  }
}

/** What the team should read. Meta's own text comes in English and technical. */
export function explainInstagramError(error: unknown): string {
  if (!(error instanceof InstagramApiError)) {
    return error instanceof Error ? error.message : 'Não foi possível falar com o Instagram.'
  }
  const text = error.message
  if (error.needsReconnect) return 'O acesso ao Instagram venceu ou foi retirado. Reconecte em Configurações → Plugins.'
  if (/disabled access to Instagram Direct/i.test(text)) {
    return 'No app do Instagram, ligue "Permitir acesso às mensagens" em Configurações → Mensagens → Ferramentas conectadas.'
  }
  if (/not business or creator/i.test(text)) return 'A conta do Instagram precisa ser profissional (empresa ou criador).'
  if (/outside (of )?(the )?allowed window/i.test(text) || error.subcode === 2534022) {
    return 'Passaram as 24 horas desde a última mensagem da pessoa. O Instagram só libera a resposta quando ela escrever de novo.'
  }
  if (error.code === 551) return 'Esta pessoa não está disponível para receber mensagens agora.'
  if (error.temporary) return 'O Instagram não respondeu agora. Tente de novo em alguns instantes.'
  return `O Instagram recusou: ${text}`
}

type Params = Record<string, string>

/** The token goes in the header, so it never shows up in an address or a log. */
export async function instagramRequest<T>(
  path: string,
  token: string | null,
  options: { method?: 'GET' | 'POST' | 'DELETE'; query?: Params; body?: unknown } = {},
): Promise<T> {
  const query = options.query ? `?${new URLSearchParams(options.query)}` : ''
  let response: Response
  try {
    response = await fetch(`${GRAPH}/${path}${query}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new InstagramApiError('Sem resposta da Meta.')
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string; code?: number; error_subcode?: number } })
    | null
  if (!response.ok || !data || data.error) {
    throw new InstagramApiError(
      data?.error?.message ?? `HTTP ${response.status}`,
      data?.error?.code ?? null,
      data?.error?.error_subcode ?? null,
      response.status,
    )
  }
  return data
}

/** Address of Meta's window, with both ways in: Instagram and Facebook. */
export function loginUrl(app: MetaAppRow, redirectUri: string, state: string): string {
  const query = new URLSearchParams({
    client_id: app.app_id,
    config_id: app.instagram_config_id ?? '',
    redirect_uri: redirectUri,
    response_type: 'code',
    // Meta's own link for this kind of access has it.
    override_default_response_type: 'true',
    prompt: 'login',
    state,
  })
  return `https://www.facebook.com/${INSTAGRAM_API_VERSION}/dialog/oauth?${query}`
}

function appSecret(app: MetaAppRow): string {
  if (!app.app_secret_encrypted) throw new Error('O app da plataforma não tem App Secret cadastrado.')
  return decrypt(app.app_secret_encrypted)
}

export async function exchangeCode(
  app: MetaAppRow,
  code: string,
  redirectUri: string,
): Promise<{ token: string; expiresAt: string | null }> {
  const query: Params = { client_id: app.app_id, client_secret: appSecret(app), code }
  const exchange = (extra: Params = {}) =>
    instagramRequest<{ access_token?: string; expires_in?: number }>('oauth/access_token', null, {
      query: { ...query, ...extra },
    })
  let data
  try {
    data = await exchange()
  } catch (error) {
    // Documented without redirect_uri; the classic login still asks for it.
    if (!(error instanceof InstagramApiError) || !/redirect_uri/i.test(error.message)) throw error
    data = await exchange({ redirect_uri: redirectUri })
  }
  if (!data.access_token) throw new InstagramApiError('A Meta não devolveu o acesso.')
  return {
    token: data.access_token,
    expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000).toISOString() : null,
  }
}

/** Permissions the company really granted, and until when. */
export async function inspectToken(
  app: MetaAppRow,
  token: string,
): Promise<{ permissions: string[]; expiresAt: string | null }> {
  const { data } = await instagramRequest<{
    data: { app_id?: string; is_valid?: boolean; scopes?: string[]; expires_at?: number }
  }>('debug_token', `${app.app_id}|${appSecret(app)}`, { query: { input_token: token } })
  if (!data?.is_valid || data.app_id !== app.app_id) {
    throw new InstagramApiError('O acesso devolvido não é deste aplicativo.', 190)
  }
  return {
    permissions: data.scopes ?? [],
    expiresAt: data.expires_at ? new Date(data.expires_at * 1000).toISOString() : null,
  }
}

export interface InstagramAccount {
  id: string
  username: string
}

export async function listInstagramAccounts(token: string): Promise<InstagramAccount[]> {
  const accounts: InstagramAccount[] = []
  let after: string | undefined
  for (let page = 0; page < 10; page++) {
    const result = await instagramRequest<{
      data?: { id: string; username?: string }[]
      paging?: { next?: string; cursors?: { after?: string } }
    }>('me/assigned_instagram_accounts', token, {
      query: { fields: 'id,username', limit: '50', ...(after ? { after } : {}) },
    })
    for (const item of result.data ?? []) accounts.push({ id: item.id, username: item.username ?? item.id })
    after = result.paging?.next ? result.paging.cursors?.after : undefined
    if (!after) break
  }
  return accounts
}

/** Who gave the access: the portfolio, and the number Meta uses for them in this app. */
export async function getTokenOwner(token: string): Promise<{ userId: string | null; businessId: string | null }> {
  const data = await instagramRequest<{ id?: string; client_business_id?: string }>('me', token, {
    query: { fields: 'id,client_business_id' },
  })
  return { userId: data.id ?? null, businessId: data.client_business_id ?? null }
}

export async function subscribeAccount(accountId: string, token: string): Promise<void> {
  const subscribe = (fields: readonly string[]) =>
    instagramRequest<{ success?: boolean }>(
      `${encodeURIComponent(accountId)}/subscribed_apps`, token,
      { method: 'POST', query: { subscribed_fields: fields.join(',') } },
    )
  // Messages must not depend on the access to comments, nor these on the live ones.
  const refused = (error: unknown) => {
    if (!(error instanceof InstagramApiError) || error.needsReconnect || error.temporary) throw error
    return null
  }
  const data =
    await subscribe([...SUBSCRIBED_FIELDS, 'comments', 'live_comments']).catch(refused) ??
    await subscribe([...SUBSCRIBED_FIELDS, 'comments']).catch(refused) ??
    await subscribe(SUBSCRIBED_FIELDS)
  if (data.success === false) throw new InstagramApiError('A Meta não ligou os avisos de mensagem.')
}

export async function unsubscribeAccount(accountId: string, token: string): Promise<void> {
  await instagramRequest(`${encodeURIComponent(accountId)}/subscribed_apps`, token, { method: 'DELETE' })
}

/** Only available after the person wrote to the company. */
export async function getInstagramProfile(
  userId: string,
  token: string,
): Promise<{ name: string | null; username: string | null }> {
  const data = await instagramRequest<{ name?: string; username?: string }>(
    encodeURIComponent(userId), token, { query: { fields: 'name,username' } },
  )
  return { name: data.name ?? null, username: data.username ?? null }
}

/** Whether the person follows the company now. Meta answers only after they wrote to it. */
export async function getInstagramFollows(userId: string, token: string): Promise<boolean> {
  const data = await instagramRequest<{ is_user_follow_business?: boolean }>(
    encodeURIComponent(userId), token, { query: { fields: 'is_user_follow_business' } },
  )
  if (typeof data.is_user_follow_business !== 'boolean') {
    throw new InstagramApiError('O Instagram não informou se a pessoa segue o perfil.', 0)
  }
  return data.is_user_follow_business
}

/** Only the fields asked for: Meta refuses the whole question when one of them is missing. */
export async function getInstagramProfileFacts(userId: string, token: string, fields: string[]): Promise<Record<string, unknown>> {
  return instagramRequest<Record<string, unknown>>(encodeURIComponent(userId), token, { query: { fields: fields.join(',') } })
}

export async function replyToInstagramComment(commentId: string, token: string, message: string): Promise<void> {
  await instagramRequest(`${encodeURIComponent(commentId)}/replies`, token, { method: 'POST', body: { message } })
}

export async function postInstagramMessage(
  accountId: string,
  token: string,
  body: Record<string, unknown>,
): Promise<{ messageId: string | null; recipientId: string | null }> {
  const data = await instagramRequest<{ message_id?: string; recipient_id?: string }>(
    `${encodeURIComponent(accountId)}/messages`, token, { method: 'POST', body },
  )
  return { messageId: data.message_id ?? null, recipientId: data.recipient_id ?? null }
}
