import type { SupabaseClient } from '@supabase/supabase-js'
import { encryptText, hashToken, newFormToken } from '@/lib/contracts/crypto'
import { sendApprovedTemplate, toE164 } from '@/lib/contracts/notify'
import { siteUrl } from '@/lib/contracts/plugin'

/** The CRM serves the agency's own leads; the panel manages everything else. */
export type TeamSystem = 'crm' | 'panel'
/** Clients get the same kind of link, for a company of their own. */
export type InviteSystem = TeamSystem | 'client'

const TTL_DAYS = 7
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/

/** Approved at Meta with these same words; {{1}} is the first name. */
export const INVITE_TEMPLATES: Record<InviteSystem, { name: string; body: string; button: string }> = {
  crm: {
    name: 'malybo_convite_atendimento',
    body: 'Olá, {{1}}. A Malybo dá as boas-vindas a você na equipe. Seu acesso ao sistema de atendimento da agência está liberado. Para começar, faça seu primeiro acesso no botão abaixo. O link é pessoal e vale por 7 dias.',
    button: 'Primeiro acesso',
  },
  panel: {
    name: 'malybo_convite_gestao',
    body: 'Olá, {{1}}. A Malybo dá as boas-vindas a você na equipe. Seu acesso ao sistema de gestão da agência está liberado. Para começar, faça seu primeiro acesso no botão abaixo. O link é pessoal e vale por 7 dias.',
    button: 'Primeiro acesso',
  },
  client: {
    name: 'malybo_acesso_cliente',
    body: 'Olá, {{1}}. Seu acesso ao sistema de gestão de marketing da Malybo está liberado, para você acompanhar atendimentos, anúncios e vendas. Para entrar, crie sua senha no botão abaixo. O link é pessoal e vale por 7 dias.',
    button: 'Criar senha',
  },
}

const INTRO: Record<InviteSystem, string> = {
  crm: 'Seu acesso ao CRM da Malybo, para atender os contatos interessados na agência.',
  panel: 'Seu acesso ao sistema de gestão da Malybo.',
  client: 'Seu acesso ao sistema de gestão de marketing da Malybo, para acompanhar atendimentos, anúncios e vendas.',
}

export const inviteUrl = (token: string) => `${siteUrl()}/convite/${token}`

/** "(11) 99900-0100" or "+351 912 345 678" → E.164; null when it is not a phone. */
export function parsePhone(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim() : ''
  const phone = text.startsWith('+') ? `+${text.replace(/\D/g, '')}` : toE164(text)
  if (!phone) return null
  return (phone.startsWith('+55') ? /^\+55[1-9]\d{9,10}$/ : /^\+[1-9]\d{9,14}$/).test(phone) ? phone : null
}

export interface InviteResult {
  link: string
  sent: boolean
  detail: string
}

/** Makes a new link (the previous one stops working) and sends it by WhatsApp. */
export async function sendInvite(
  db: SupabaseClient,
  accountId: string,
  person: { userId: string; system: InviteSystem; phone: string; name: string },
): Promise<InviteResult> {
  const token = newFormToken()
  const { error } = await db.from('team_invites').upsert({
    user_id: person.userId,
    system: person.system,
    phone: person.phone,
    token_hash: hashToken(token),
    token_enc: encryptText(token),
    expires_at: new Date(Date.now() + TTL_DAYS * 86_400_000).toISOString(),
    used_at: null,
    sent_at: null,
    send_error: null,
  })
  if (error) throw error

  let sent = false
  let detail = 'Sem WhatsApp cadastrado.'
  if (person.phone) {
    try {
      // Template only: a plain text would leave the link readable in the CRM inbox.
      const result = await sendApprovedTemplate(db, accountId, person.phone, person.name, {
        template: INVITE_TEMPLATES[person.system].name,
        body: [person.name.split(/\s+/)[0]],
        button: token,
      })
      sent = result?.ok === true
      detail = result ? result.detail : 'O modelo da mensagem ainda não foi aprovado pela Meta.'
    } catch (failure) {
      detail = failure instanceof Error ? failure.message : 'Erro no envio.'
    }
  }
  const { error: saveError } = await db
    .from('team_invites')
    .update(sent ? { sent_at: new Date().toISOString() } : { send_error: detail.slice(0, 300) })
    .eq('user_id', person.userId)
  if (saveError) console.error('[team-invites] send status not saved:', saveError.message)
  return { link: inviteUrl(token), sent, detail }
}

const INVALID = 'Link inválido.'
const USED = 'Este link já foi usado. Entre com seu e-mail e senha.'
const EXPIRED = 'Este link expirou. Peça um novo link à Malybo.'

export async function inviteInfo(
  db: SupabaseClient,
  token: string,
): Promise<{ valid: boolean; reason?: string; intro?: string }> {
  if (!TOKEN.test(token)) return { valid: false, reason: INVALID }
  const { data } = await db
    .from('team_invites')
    .select('system, used_at, expires_at')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  if (!data) return { valid: false, reason: INVALID }
  if (data.used_at) return { valid: false, reason: USED }
  if (new Date(data.expires_at).getTime() < Date.now()) return { valid: false, reason: EXPIRED }
  return { valid: true, intro: INTRO[data.system as InviteSystem] }
}

/** Sets the password. The link is claimed first, so two tabs cannot both use it. */
export async function acceptInvite(
  db: SupabaseClient,
  token: string,
  password: string,
): Promise<{ email: string } | { error: string; status: number }> {
  if (password.length < 8 || password.length > 72) {
    return { error: 'A senha precisa ter entre 8 e 72 caracteres.', status: 400 }
  }
  const info = await inviteInfo(db, token)
  if (!info.valid) return { error: info.reason ?? INVALID, status: 410 }
  const hash = hashToken(token)
  const now = new Date().toISOString()
  const { data: claimed, error } = await db
    .from('team_invites')
    .update({ used_at: now })
    .eq('token_hash', hash)
    .is('used_at', null)
    .gt('expires_at', now)
    .select('user_id')
    .maybeSingle()
  if (error) throw error
  if (!claimed) return { error: USED, status: 409 }
  const { data, error: passwordError } = await db.auth.admin.updateUserById(claimed.user_id, { password })
  if (passwordError || !data.user) {
    await db.from('team_invites').update({ used_at: null }).eq('token_hash', hash)
    if (passwordError?.code === 'weak_password') {
      return { error: 'Essa senha é fácil de adivinhar. Escolha outra.', status: 400 }
    }
    throw passwordError ?? new Error('senha não salva')
  }
  return { email: data.user.email ?? '' }
}
