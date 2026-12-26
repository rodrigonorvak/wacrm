import { createHash } from 'node:crypto'
import { formatWithoutMedia, toContentType, type WhatsAppMessage } from './message-content'
import { normalizePhone, phonesMatch } from './phone-utils'

/** Shown until (or in case) Meta sends the file of an old message. */
export const MISSING_MEDIA_TEXT = 'Arquivo não disponível no histórico'

/** Old conversations and the phone's address book: never treated as new messages. */
export const isHistoryField = (field: string) => field === 'history' || field === 'smb_app_state_sync'

export interface HistoryMessage extends Omit<WhatsAppMessage, 'from'> {
  /** Missing when the customer has no known number. */
  from?: string
  from_user_id?: string
  history_context?: { status?: string }
}
interface HistoryThread {
  id?: string
  context?: { wa_id?: string; username?: string }
  messages?: HistoryMessage[]
}
export interface HistoryPayload {
  own: string
  chunks: {
    metadata?: { phase?: number; chunk_order?: number; progress?: number }
    threads?: HistoryThread[]
    errors?: { code?: number; message?: string; title?: string }[]
  }[]
}
export interface PhoneContact {
  phone: string
  name: string
}
export type HistoryEvent = { phoneNumberId: string; key: string } & (
  | { kind: 'history'; payload: HistoryPayload }
  | { kind: 'media'; payload: HistoryMessage }
  | { kind: 'contacts'; payload: PhoneContact[] }
)

interface HistoryValue {
  metadata?: { display_phone_number?: string; phone_number_id?: string }
  history?: HistoryPayload['chunks']
  messages?: HistoryMessage[]
  state_sync?: {
    type?: string
    action?: string
    contact?: { full_name?: string; first_name?: string; phone_number?: string }
  }[]
}

const keyOf = (kind: string, payload: unknown) =>
  `${kind}:${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`

/** Picks the history out of a notice, keeping only what will be saved. */
export function parseHistoryEvents(body: unknown): HistoryEvent[] {
  const events: HistoryEvent[] = []
  const entries = (body as { entry?: { changes?: { field: string; value?: HistoryValue }[] }[] } | null)?.entry
  for (const entry of Array.isArray(entries) ? entries : []) {
    for (const { field, value } of entry.changes ?? []) {
      const phoneNumberId = value?.metadata?.phone_number_id
      if (!value || !phoneNumberId || !isHistoryField(field)) continue
      if (field === 'smb_app_state_sync') {
        const contacts = (value.state_sync ?? []).flatMap(({ action, contact }) => {
          const name = (contact?.full_name || contact?.first_name || '').trim()
          return action !== 'remove' && name && contact?.phone_number
            ? [{ phone: contact.phone_number, name }]
            : []
        })
        if (contacts.length > 0) {
          events.push({ phoneNumberId, kind: 'contacts', key: keyOf('contacts', contacts), payload: contacts })
        }
        continue
      }
      if (value.history?.length) {
        const payload = { own: value.metadata?.display_phone_number ?? '', chunks: value.history }
        events.push({ phoneNumberId, kind: 'history', key: keyOf('history', payload), payload })
      }
      for (const message of value.messages ?? []) {
        if (message.id) events.push({ phoneNumberId, kind: 'media', key: `media:${message.id}`, payload: message })
      }
    }
  }
  return events
}

export interface ImportedMessage {
  id: string
  from_customer: boolean
  type: string
  text: string | null
  at: string
  status: string
}

const STATUS: Record<string, string> = { READ: 'read', PLAYED: 'read', DELIVERED: 'delivered', ERROR: 'failed' }
// Reactions and corrections point at another message and have no text of their own.
const NOT_MESSAGES = new Set(['reaction', 'edit', 'revoke'])
const MEDIA = new Set(['media_placeholder', 'image', 'video', 'audio', 'document', 'sticker'])

/** One conversation ready to save, or null when there is no number to save it under. */
export function readThread(
  thread: HistoryThread,
  own: string,
): { phone: string; messages: ImportedMessage[]; unreadable: number } | null {
  const phone = normalizePhone(thread.id || thread.context?.wa_id || '')
  if (phone.length < 8 || phonesMatch(phone, own)) return null
  const messages: ImportedMessage[] = []
  let unreadable = 0
  for (const message of thread.messages ?? []) {
    if (NOT_MESSAGES.has(message.type)) continue
    const at = new Date(Number(message.timestamp) * 1000)
    if (!message.id || !(at.getTime() > 0)) {
      unreadable++
      continue
    }
    const fromCustomer = !message.from || !!message.from_user_id || phonesMatch(message.from, phone)
    const media = MEDIA.has(message.type)
    messages.push({
      id: message.id,
      from_customer: fromCustomer,
      type: media ? 'text' : toContentType(message.type),
      text: media ? MISSING_MEDIA_TEXT : formatWithoutMedia(message as WhatsAppMessage).contentText,
      at: at.toISOString(),
      status: fromCustomer ? 'delivered' : (STATUS[message.history_context?.status ?? ''] ?? 'sent'),
    })
  }
  return { phone, messages, unreadable }
}
