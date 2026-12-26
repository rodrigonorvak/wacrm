import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  explainInstagramError, getInstagramFollows, getInstagramProfileFacts, InstagramApiError, postInstagramMessage, replyToInstagramComment,
} from './api'
import { loadInstagramConnection, markReconnect } from './connection'
import { fileExtension, INSTAGRAM_FILES, INSTAGRAM_TEXT_BYTES, INSTAGRAM_WINDOW_MS, textBytes } from './constants'

/** `status` is the HTTP answer; `code` is stable for integrations. */
export class InstagramSendError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message)
    this.name = 'InstagramSendError'
  }
}

const ATTACHMENTS: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', document: 'file' }

export interface InstagramOutgoing {
  messageType: string
  contentText?: string | null
  mediaUrl?: string | null
  /** Options the person can tap, under a text. */
  quickReplies?: { id: string; title: string }[]
  /** For messageType "template": a text with buttons, or cards side by side. */
  template?: InstagramTemplate
}

/** `url` opens a site; without it the tap comes back with the id. */
export interface InstagramButton { id: string; title: string; url?: string }
export type InstagramTemplate =
  | { text: string; buttons: InstagramButton[] }
  | { cards: { title: string; subtitle?: string; image?: string; buttons: InstagramButton[] }[] }

const templateButtons = (buttons: InstagramButton[]) => buttons.map(({ id, title, url }) =>
  url ? { type: 'web_url', url, title } : { type: 'postback', title, payload: id })

function buildTemplate(template: InstagramTemplate) {
  if ('text' in template) {
    return { template_type: 'button', text: template.text, buttons: templateButtons(template.buttons) }
  }
  return {
    template_type: 'generic',
    elements: template.cards.map(({ title, subtitle, image, buttons }) => ({
      title,
      ...(subtitle?.trim() ? { subtitle } : {}),
      ...(image ? { image_url: image } : {}),
      ...(buttons.length ? { buttons: templateButtons(buttons) } : {}),
    })),
  }
}

/** The same message for who cannot receive buttons: the person types the option or opens the link. */
function templateAsText({ text, buttons }: Extract<InstagramTemplate, { text: string }>) {
  const links = buttons.filter(({ url }) => url).map(({ title, url }) => `${title}: ${url}`)
  const options = buttons.filter(({ url }) => !url).map(({ title }) => `"${title}"`)
  return [text, ...links, options.length ? `Responda ${options.join(' ou ')}` : ''].filter(Boolean).join('\n\n')
}

/** Refuses here what Instagram would refuse, with a reason people understand. */
export function buildInstagramMessage(params: InstagramOutgoing): Record<string, unknown> {
  const { messageType, contentText, mediaUrl } = params
  if (messageType === 'template' && params.template) {
    return { attachment: { type: 'template', payload: buildTemplate(params.template) } }
  }
  if (messageType === 'text') {
    if (!contentText?.trim()) throw new InstagramSendError('bad_request', 'Escreva o texto da mensagem', 400)
    if (textBytes(contentText) > INSTAGRAM_TEXT_BYTES) {
      throw new InstagramSendError('bad_request', 'A mensagem passa do limite do Instagram. Divida em mensagens menores.', 400)
    }
    return {
      text: contentText,
      ...(params.quickReplies?.length
        ? { quick_replies: params.quickReplies.map(({ id, title }) => ({ content_type: 'text', title, payload: id })) }
        : {}),
    }
  }
  const rule = INSTAGRAM_FILES[messageType]
  if (!rule) {
    throw new InstagramSendError('unsupported', 'No Instagram dá para enviar texto, foto, vídeo, áudio e PDF.', 400)
  }
  if (!mediaUrl || !URL.canParse(mediaUrl)) {
    throw new InstagramSendError('bad_request', 'Envie o arquivo da mensagem', 400)
  }
  if (!rule.allowed.includes(fileExtension(mediaUrl))) throw new InstagramSendError('unsupported', rule.hint, 400)
  if (messageType !== 'document' && contentText?.trim()) {
    throw new InstagramSendError('unsupported', 'O Instagram não aceita legenda. Envie o texto em outra mensagem.', 400)
  }
  return { attachment: { type: ATTACHMENTS[messageType], payload: { url: mediaUrl } } }
}

async function openConnection(accountId: string) {
  const connection = await loadInstagramConnection(accountId)
  if (!connection?.external_account_id) {
    throw new InstagramSendError('instagram_not_configured', 'O Instagram não está conectado. Conecte em Configurações → Plugins.', 400)
  }
  if (connection.status === 'reconnect') {
    throw new InstagramSendError('instagram_reconnect', 'O acesso ao Instagram terminou. Reconecte em Configurações → Plugins.', 400)
  }
  return connection as typeof connection & { external_account_id: string }
}

/** The connected account and who the contact is there. */
async function openIdentity(accountId: string, contactId: string) {
  const connection = await openConnection(accountId)
  const { data: identities, error } = await supabaseAdmin()
    .from('contact_channel_identities')
    .select('external_account_id, external_user_id, last_inbound_at')
    .eq('account_id', accountId).eq('contact_id', contactId).eq('channel', 'instagram')
  if (error) throw error
  const identity = identities?.find((item) => item.external_account_id === connection.external_account_id)
  if (!identity) {
    throw new InstagramSendError('other_account', 'Esta conversa é de outra conta do Instagram, que não está mais conectada.', 400)
  }
  return { connection, identity: identity as { external_user_id: string; last_inbound_at: string | null } }
}

/** Only if an answer is allowed now. */
async function openChannel(accountId: string, contactId: string) {
  const { connection, identity } = await openIdentity(accountId, contactId)
  const last = identity.last_inbound_at ? new Date(identity.last_inbound_at).getTime() : 0
  if (Date.now() - last >= INSTAGRAM_WINDOW_MS) {
    throw new InstagramSendError('window_closed', 'Passaram as 24 horas desde a última mensagem da pessoa. O Instagram só libera a resposta quando ela escrever de novo.', 400)
  }
  return { connection, userId: identity.external_user_id }
}

async function post(accountId: string, contactId: string, body: Record<string, unknown>) {
  const { connection, userId } = await openChannel(accountId, contactId)
  try {
    const { messageId } = await postInstagramMessage(
      connection.external_account_id, decrypt(connection.access_token_enc),
      { recipient: { id: userId }, ...body },
    )
    return messageId
  } catch (error) {
    return refused(connection.id, error)
  }
}

async function refused(connectionId: string, error: unknown): Promise<never> {
  if (error instanceof InstagramApiError && error.needsReconnect) await markReconnect(connectionId, error)
  console.error('[instagram] send refused:', error instanceof Error ? error.message : error)
  throw new InstagramSendError('meta_error', explainInstagramError(error), 502)
}

/**
 * The one message Instagram allows for a comment, before the person writes.
 * Anything else has to wait for their answer.
 */
export async function sendInstagramCommentMessage(
  accountId: string, contactId: string, commentId: string, params: InstagramOutgoing,
): Promise<string> {
  const buttons = params.messageType === 'template' && params.template && 'text' in params.template ? params.template : null
  if (params.messageType !== 'text' && !buttons) {
    throw new InstagramSendError('unsupported', 'A primeira mensagem depois do comentário precisa ser de texto.', 400)
  }
  const { connection, identity } = await openIdentity(accountId, contactId)
  const send = (message: Record<string, unknown>) =>
    postInstagramMessage(connection.external_account_id, decrypt(connection.access_token_enc), {
      recipient: { comment_id: commentId }, message,
    })
  let sent
  try {
    sent = await send(buildInstagramMessage(params)).catch((error) => {
      // Meta documents only text here. Without the options the person can type one.
      const again = (params.quickReplies?.length || buttons) && error instanceof InstagramApiError &&
        !error.temporary && !error.needsReconnect
      if (!again) throw error
      if (buttons) return send(buildInstagramMessage({ messageType: 'text', contentText: templateAsText(buttons) }))
      const options = params.quickReplies!.map(({ title }) => `"${title}"`).join(' ou ')
      return send(buildInstagramMessage({ messageType: 'text', contentText: `${params.contentText}\n\nResponda ${options}` }))
    })
  } catch (error) {
    return refused(connection.id, error)
  }
  if (!sent.messageId) throw new InstagramSendError('meta_error', 'O Instagram não confirmou o envio.', 502)
  if (sent.recipientId && sent.recipientId !== identity.external_user_id) {
    // The answer will arrive with this id.
    const { error } = await supabaseAdmin().from('contact_channel_identities')
      .update({ external_user_id: sent.recipientId })
      .eq('account_id', accountId).eq('contact_id', contactId).eq('channel', 'instagram')
      .eq('external_user_id', identity.external_user_id)
    if (error) console.warn('[instagram] could not link the person of the comment:', error.message)
  }
  return sent.messageId
}

export async function sendInstagramPublicReply(accountId: string, commentId: string, text: string) {
  const connection = await openConnection(accountId)
  try {
    await replyToInstagramComment(commentId, decrypt(connection.access_token_enc), text)
  } catch (error) {
    await refused(connection.id, error)
  }
}

/** Throws when Instagram does not say. Never guess: people are promised something for following. */
export async function followsOnInstagram(accountId: string, contactId: string): Promise<boolean> {
  const { connection, identity } = await openIdentity(accountId, contactId)
  const check = () => getInstagramFollows(identity.external_user_id, decrypt(connection.access_token_enc))
  try {
    return await check().catch((error) => {
      if (error instanceof InstagramApiError && error.temporary) return check()
      throw error
    })
  } catch (error) {
    return refused(connection.id, error)
  }
}

const PROFILE_FIELDS = {
  ig_follows: 'is_user_follow_business', ig_followed: 'is_business_follow_user', ig_verified: 'is_verified_user', ig_followers: 'follower_count',
} as const

/** What Instagram tells about the person now. Throws when it leaves out something that was asked. */
export async function instagramProfile(accountId: string, contactId: string, wanted: string[]) {
  const { connection, identity } = await openIdentity(accountId, contactId)
  const fields = [...new Set(wanted)].map((subject) => PROFILE_FIELDS[subject as keyof typeof PROFILE_FIELDS])
  const ask = () => getInstagramProfileFacts(identity.external_user_id, decrypt(connection.access_token_enc), fields)
  let facts: Record<string, unknown>
  try {
    facts = await ask().catch((error) => {
      if (error instanceof InstagramApiError && error.temporary) return ask()
      throw error
    })
  } catch (error) {
    return refused(connection.id, error)
  }
  for (const field of fields) {
    if (typeof facts[field] !== (field === 'follower_count' ? 'number' : 'boolean')) throw new Error(`Instagram did not tell ${field}`)
  }
  return {
    follows: facts.is_user_follow_business === true, followed: facts.is_business_follow_user === true,
    verified: facts.is_verified_user === true, followers: Number(facts.follower_count ?? 0),
  }
}

export async function sendInstagramMessage(
  accountId: string,
  contactId: string,
  params: InstagramOutgoing & { replyToMid?: string },
): Promise<string> {
  const message = buildInstagramMessage(params)
  const messageId = await post(accountId, contactId, {
    message,
    ...(params.replyToMid ? { reply_to: { mid: params.replyToMid } } : {}),
  })
  if (!messageId) throw new InstagramSendError('meta_error', 'O Instagram não confirmou o envio.', 502)
  return messageId
}

/** An empty emoji takes the reaction back. */
export async function sendInstagramReaction(accountId: string, contactId: string, mid: string, emoji: string) {
  await post(accountId, contactId, {
    sender_action: emoji ? 'react' : 'unreact',
    payload: { message_id: mid.split('#')[0], ...(emoji ? { reaction: emoji } : {}) },
  })
}
