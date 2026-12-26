import { supabaseAdmin } from '@/lib/flows/admin-client'
import type { InteractiveCardsPayload, SentButton, SentInteractivePayload } from '@/lib/whatsapp/interactive'
import type { CommentToAnswer } from '@/lib/flows/types'
import { sendInstagramCommentMessage, sendInstagramMessage, type InstagramOutgoing } from './send'

interface FlowMessage {
  accountId: string
  conversationId: string
  contactId: string
  /** The run started on a comment: its first message goes as the answer to it. */
  comment?: CommentToAnswer
}

/** Sends a flow message and saves it as the bot's. Same result as the WhatsApp senders. */
async function deliver(
  { accountId, conversationId, contactId, comment }: FlowMessage,
  outgoing: InstagramOutgoing,
  row: { content_type: string; content_text: string | null; media_url?: string; interactive_payload?: SentInteractivePayload },
  preview: string,
): Promise<{ whatsapp_message_id: string }> {
  const messageId = comment && !comment.answered
    ? await sendInstagramCommentMessage(accountId, contactId, comment.id, outgoing)
    : await sendInstagramMessage(accountId, contactId, outgoing)
  if (comment) comment.answered = true
  const db = supabaseAdmin()
  // Instagram's own copy of the message may have been saved first: this one wins.
  const { error } = await db.from('messages').upsert(
    {
      conversation_id: conversationId, sender_type: 'bot', sent_from_phone: false,
      message_id: messageId, status: 'sent', ...row,
    },
    { onConflict: 'conversation_id,message_id' },
  )
  if (error) throw new Error(`enviada pelo Instagram, mas não salva no CRM: ${error.message}`)
  const now = new Date().toISOString()
  await db.from('conversations')
    .update({ last_message_text: preview, last_message_at: now, updated_at: now })
    .eq('id', conversationId)
  return { whatsapp_message_id: messageId }
}

export function sendFlowText(args: FlowMessage & { text: string }) {
  return deliver(
    args, { messageType: 'text', contentText: args.text }, { content_type: 'text', content_text: args.text }, args.text,
  )
}

export function sendFlowMedia(args: FlowMessage & { kind: string; link: string }) {
  return deliver(
    args, { messageType: args.kind, mediaUrl: args.link },
    { content_type: args.kind, content_text: null, media_url: args.link },
    { image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento' }[args.kind] ?? 'Arquivo',
  )
}

/** Options appear as quick replies. Instagram has no title or footer around them. */
export function sendFlowOptions(args: FlowMessage & {
  bodyText: string
  headerText?: string
  footerText?: string
  buttons: { id: string; title: string }[]
}) {
  const text = optionsText(args.bodyText, args.headerText, args.footerText)
  return deliver(
    args, { messageType: 'text', contentText: text, quickReplies: args.buttons },
    {
      content_type: 'interactive', content_text: text,
      interactive_payload: { kind: 'buttons', body: text, buttons: args.buttons },
    },
    args.bodyText,
  )
}

/** A text with up to three buttons that stay in the conversation. */
export function sendFlowButtons(args: FlowMessage & { text: string; buttons: SentButton[] }) {
  const { text, buttons } = args
  return deliver(
    args, { messageType: 'template', template: { text, buttons } },
    { content_type: 'interactive', content_text: text, interactive_payload: { kind: 'buttons', body: text, buttons } },
    text,
  )
}

export function sendFlowCards(args: FlowMessage & { cards: InteractiveCardsPayload['cards'] }) {
  const { cards } = args
  return deliver(
    args, { messageType: 'template', template: { cards } },
    { content_type: 'interactive', content_text: cards[0]?.title ?? '', interactive_payload: { kind: 'cards', body: '', cards } },
    cards[0]?.title || 'Cartão',
  )
}

const optionsText = (body: string, header?: string, footer?: string) =>
  [header, body, footer].map((part) => part?.trim()).filter(Boolean).join('\n\n')
