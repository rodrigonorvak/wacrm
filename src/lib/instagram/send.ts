import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { explainInstagramError, InstagramApiError, postInstagramMessage } from './api'
import { loadInstagramConnection, markReconnect } from './connection'
import { INSTAGRAM_TEXT_BYTES, INSTAGRAM_WINDOW_MS, textBytes } from './constants'

/** `status` is the HTTP answer; `code` is stable for integrations. */
export class InstagramSendError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message)
    this.name = 'InstagramSendError'
  }
}

const ATTACHMENTS: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', document: 'file' }
const EXTENSIONS: Record<string, { allowed: string[]; hint: string }> = {
  image: { allowed: ['png', 'jpg', 'jpeg'], hint: 'O Instagram aceita fotos em PNG ou JPG.' },
  video: { allowed: ['mp4', 'ogg', 'avi', 'mov', 'webm'], hint: 'O Instagram aceita vídeos em MP4, MOV, AVI, OGG ou WEBM.' },
  audio: { allowed: ['aac', 'm4a', 'wav', 'mp4'], hint: 'O Instagram aceita áudios em M4A, AAC, WAV ou MP4.' },
  document: { allowed: ['pdf'], hint: 'O Instagram só aceita documentos em PDF.' },
}

export interface InstagramOutgoing {
  messageType: string
  contentText?: string | null
  mediaUrl?: string | null
}

/** Refuses here what Instagram would refuse, with a reason people understand. */
export function buildInstagramMessage(params: InstagramOutgoing): Record<string, unknown> {
  const { messageType, contentText, mediaUrl } = params
  if (messageType === 'text') {
    if (!contentText?.trim()) throw new InstagramSendError('bad_request', 'Escreva o texto da mensagem', 400)
    if (textBytes(contentText) > INSTAGRAM_TEXT_BYTES) {
      throw new InstagramSendError('bad_request', 'A mensagem passa do limite do Instagram. Divida em mensagens menores.', 400)
    }
    return { text: contentText }
  }
  const rule = EXTENSIONS[messageType]
  if (!rule) {
    throw new InstagramSendError('unsupported', 'No Instagram dá para enviar texto, foto, vídeo, áudio e PDF.', 400)
  }
  let extension = ''
  try {
    extension = new URL(mediaUrl ?? '').pathname.split('.').pop()?.toLowerCase() ?? ''
  } catch {
    throw new InstagramSendError('bad_request', 'Envie o arquivo da mensagem', 400)
  }
  if (!rule.allowed.includes(extension)) throw new InstagramSendError('unsupported', rule.hint, 400)
  if (messageType !== 'document' && contentText?.trim()) {
    throw new InstagramSendError('unsupported', 'O Instagram não aceita legenda. Envie o texto em outra mensagem.', 400)
  }
  return { attachment: { type: ATTACHMENTS[messageType], payload: { url: mediaUrl } } }
}

/** The connected account and the person, only if an answer is allowed now. */
async function openChannel(accountId: string, contactId: string) {
  const connection = await loadInstagramConnection(accountId)
  if (!connection?.external_account_id) {
    throw new InstagramSendError('instagram_not_configured', 'O Instagram não está conectado. Conecte em Configurações → Plugins.', 400)
  }
  if (connection.status === 'reconnect') {
    throw new InstagramSendError('instagram_reconnect', 'O acesso ao Instagram terminou. Reconecte em Configurações → Plugins.', 400)
  }
  const { data: identities, error } = await supabaseAdmin()
    .from('contact_channel_identities')
    .select('external_account_id, external_user_id, last_inbound_at')
    .eq('account_id', accountId).eq('contact_id', contactId).eq('channel', 'instagram')
  if (error) throw error
  const identity = identities?.find((item) => item.external_account_id === connection.external_account_id)
  if (!identity) {
    throw new InstagramSendError('other_account', 'Esta conversa é de outra conta do Instagram, que não está mais conectada.', 400)
  }
  const last = identity.last_inbound_at ? new Date(identity.last_inbound_at).getTime() : 0
  if (Date.now() - last >= INSTAGRAM_WINDOW_MS) {
    throw new InstagramSendError('window_closed', 'Passaram as 24 horas desde a última mensagem da pessoa. O Instagram só libera a resposta quando ela escrever de novo.', 400)
  }
  return { connection, userId: identity.external_user_id as string }
}

async function post(accountId: string, contactId: string, body: Record<string, unknown>) {
  const { connection, userId } = await openChannel(accountId, contactId)
  try {
    return await postInstagramMessage(
      connection.external_account_id!, decrypt(connection.access_token_enc),
      { recipient: { id: userId }, ...body },
    )
  } catch (error) {
    if (error instanceof InstagramApiError && error.needsReconnect) await markReconnect(connection.id, error)
    console.error('[instagram] send refused:', error instanceof Error ? error.message : error)
    throw new InstagramSendError('meta_error', explainInstagramError(error), 502)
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
