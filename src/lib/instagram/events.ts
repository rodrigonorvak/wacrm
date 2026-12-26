import type { ParsedInbound } from '@/lib/flows/types'
import { INSTAGRAM_CONTACT_FALLBACK } from './constants'

/** One conversation notice, as Meta sends it inside `entry[].messaging[]`. */
export interface InstagramMessagingEvent {
  sender?: { id?: string }
  recipient?: { id?: string }
  timestamp?: number
  message?: {
    mid?: string
    text?: string
    is_echo?: boolean
    is_deleted?: boolean
    is_self?: boolean
    is_unsupported?: boolean
    quick_reply?: { payload?: string }
    reply_to?: { mid?: string; story?: { id?: string; url?: string } }
    attachments?: { type?: string; payload?: { url?: string; title?: string } }[]
    referral?: InstagramReferral
  }
  reaction?: { mid?: string; action?: string; emoji?: string }
  postback?: { mid?: string; title?: string; payload?: string; referral?: InstagramReferral }
  read?: { mid?: string }
  message_edit?: { mid?: string; text?: string; num_edit?: number | string }
  comment?: InstagramComment
  /** Opened an existing conversation by a link of the company. */
  referral?: InstagramReferral
}

export interface InstagramReferral {
  ref?: string
  source?: string
  type?: string
  ad_id?: string
}

/** A comment on a post, as it comes inside `entry[].changes[]`. */
export interface InstagramComment {
  id: string
  text?: string
  /** Only in answers to another comment. */
  parent_id?: string
  from?: { id?: string; username?: string }
  media?: { id?: string; original_media_id?: string }
  /** Made during a live broadcast. */
  live?: boolean
}

export interface IncomingEvent {
  externalAccountId: string
  key: string
  payload: InstagramMessagingEvent
}

/**
 * The same notice always gives the same key, so a repeated delivery is
 * dropped by the database. Null = nothing the CRM uses.
 */
export function eventKey(event: InstagramMessagingEvent): string | null {
  const { message, reaction, postback, read, message_edit: edit, comment } = event
  if (comment?.id) return `comment:${comment.id}`
  if (message?.mid) return message.is_deleted ? `deleted:${message.mid}` : `message:${message.mid}`
  if (reaction?.mid) {
    return `reaction:${reaction.mid}:${event.sender?.id}:${reaction.action}:${event.timestamp}`
  }
  if (postback) {
    return `postback:${postback.mid ?? `${event.sender?.id}:${event.timestamp}`}`
  }
  if (read?.mid) return `read:${read.mid}`
  if (event.referral) return `referral:${event.sender?.id}:${event.timestamp}`
  if (edit?.mid) return `edit:${edit.mid}:${edit.num_edit ?? event.timestamp}`
  return null
}

/** Splits a delivery into events. Anything out of shape is ignored. */
export function parseInstagramWebhook(body: unknown): IncomingEvent[] {
  const { object, entry } = (body ?? {}) as { object?: unknown; entry?: unknown }
  if (object !== 'instagram' || !Array.isArray(entry)) return []
  const events: IncomingEvent[] = []
  for (const item of entry) {
    if (typeof item?.id !== 'string') continue
    for (const change of Array.isArray(item.changes) ? item.changes : []) {
      // Meta names the id differently depending on the kind of login.
      const id = change?.value?.id ?? change?.value?.comment_id
      const live = change?.field === 'live_comments'
      if ((!live && change?.field !== 'comments') || typeof id !== 'string') continue
      const { text, parent_id, from, media } = change.value as InstagramComment
      events.push({
        externalAccountId: item.id,
        key: `comment:${id}`.slice(0, 1000),
        payload: {
          timestamp: typeof item.time === 'number' ? item.time * (item.time < 1e12 ? 1000 : 1) : undefined,
          comment: { id, text, parent_id, from, media, ...(live ? { live } : {}) },
        },
      })
    }
    if (!Array.isArray(item.messaging)) continue
    for (const payload of item.messaging as InstagramMessagingEvent[]) {
      if (!payload || typeof payload !== 'object') continue
      const key = eventKey(payload)
      if (!key || !payload.sender?.id || !payload.recipient?.id) continue
      // The account has to be one of the two sides of its own conversation.
      if (payload.sender.id !== item.id && payload.recipient.id !== item.id) continue
      events.push({ externalAccountId: item.id, key: key.slice(0, 1000), payload })
    }
  }
  return events
}

export interface MessagePart {
  contentType: 'text' | 'image' | 'video' | 'audio' | 'document' | 'interactive'
  text: string | null
  /** Temporary Meta address, to be copied into the CRM. */
  mediaUrl: string | null
  interactiveReplyId: string | null
}

const MEDIA_TYPES: Record<string, 'image' | 'video' | 'audio' | 'document'> = {
  image: 'image', video: 'video', audio: 'audio', file: 'document', media: 'image',
}
const SHARED: Record<string, string> = {
  share: 'Compartilhou uma publicação',
  ig_post: 'Compartilhou uma publicação',
  reel: 'Compartilhou um reel',
  ig_reel: 'Compartilhou um reel',
  story: 'Compartilhou um story',
  ig_story: 'Compartilhou um story',
}

/** What appears in the conversation. A message with several files becomes several bubbles. */
export function messageParts(event: InstagramMessagingEvent): MessagePart[] {
  const part = (values: Partial<MessagePart>): MessagePart => ({
    contentType: 'text', text: null, mediaUrl: null, interactiveReplyId: null, ...values,
  })
  if (event.postback) {
    return [part({
      contentType: 'interactive',
      text: event.postback.title ?? null,
      interactiveReplyId: event.postback.payload ?? null,
    })]
  }
  if (event.referral && !event.message) {
    return [part({ text: event.referral.source === 'ADS' ? 'Abriu a conversa por um anúncio' : 'Abriu a conversa pelo seu link' })]
  }
  const message = event.message
  if (!message) return []

  const parts: MessagePart[] = []
  // Story media disappears at Instagram and belongs to who posted it: the CRM
  // says what happened and does not keep a copy.
  if (message.reply_to?.story) parts.push(part({ text: 'Respondeu ao seu story' }))
  for (const attachment of message.attachments ?? []) {
    const type = attachment.type ?? ''
    if (type === 'story_mention') {
      parts.push(part({ text: 'Mencionou você em um story' }))
    } else if (MEDIA_TYPES[type] && attachment.payload?.url) {
      parts.push(part({ contentType: MEDIA_TYPES[type], mediaUrl: attachment.payload.url }))
    } else if (SHARED[type]) {
      const detail = attachment.payload?.title || attachment.payload?.url
      parts.push(part({ text: [SHARED[type], detail].filter(Boolean).join('\n') }))
    } else {
      parts.push(part({ text: 'Enviou um conteúdo que só abre no Instagram' }))
    }
  }
  if (message.text) {
    parts.push(message.quick_reply?.payload
      ? part({ contentType: 'interactive', text: message.text, interactiveReplyId: message.quick_reply.payload })
      : part({ text: message.text }))
  }
  if (parts.length === 0) parts.push(part({ text: 'Enviou um conteúdo que só abre no Instagram' }))
  return parts
}

/** The id under which the event is saved in the conversation. */
export const eventMid = (event: InstagramMessagingEvent): string =>
  event.message?.mid ?? event.postback?.mid ??
  `${event.postback ? 'postback' : 'referral'}:${event.sender?.id}:${event.timestamp}`

function origin({ message, postback, referral }: InstagramMessagingEvent) {
  const from = message?.referral ?? postback?.referral ?? referral
  return from ? { referral: { source: from.source, ref: from.ref, ad_id: from.ad_id } } : {}
}

/** What a flow should react to, or null when it is not something said to the company. */
export function flowInput(event: InstagramMessagingEvent): ParsedInbound | null {
  const { message, postback } = event
  if (postback) {
    const id = postback.payload || postback.title
    if (!id) return null
    return {
      kind: 'interactive_reply', reply_id: id, reply_title: postback.title ?? '',
      meta_message_id: eventMid(event), ...origin(event),
    }
  }
  if (event.referral && !message) {
    return { kind: 'text', text: '', opened: true, meta_message_id: eventMid(event), ...origin(event) }
  }
  if (!message?.mid) return null
  if (message.quick_reply?.payload) {
    return {
      kind: 'interactive_reply', reply_id: message.quick_reply.payload, reply_title: message.text ?? '',
      meta_message_id: message.mid,
    }
  }
  const attachments = message.attachments ?? []
  // Mentioning the company in a story is not writing to it.
  if (!message.text && attachments.length > 0 && attachments.every(({ type }) => type === 'story_mention')) return null
  return {
    kind: 'text', text: message.text ?? '', meta_message_id: message.mid,
    ...(message.reply_to?.story ? { story_reply: true, story_id: message.reply_to.story.id } : {}),
    ...origin(event),
  }
}

const PREVIEW: Record<string, string> = {
  image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento',
}
export const partPreview = (part: MessagePart) =>
  part.text?.split('\n')[0] || PREVIEW[part.contentType] || INSTAGRAM_CONTACT_FALLBACK
