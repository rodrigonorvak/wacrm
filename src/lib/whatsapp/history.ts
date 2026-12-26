import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from './encryption'
import {
  MISSING_MEDIA_TEXT, readThread, type HistoryEvent, type HistoryMessage, type HistoryPayload, type PhoneContact,
} from './history-events'
import { parseMessageContent, toContentType, type WhatsAppMessage } from './message-content'

const MAX_ATTEMPTS = 8
const PARALLEL_THREADS = 5
const HOUR = 60 * 60 * 1000
const NOT_SHARED = 2593109

type QueuedEvent = {
  id: string
  account_id: string
  phone_number_id: string
  attempts: number
  created_at: string
} & (
  | { kind: 'history'; payload: HistoryPayload | null }
  | { kind: 'media'; payload: HistoryMessage | null }
  | { kind: 'contacts'; payload: PhoneContact[] | null }
)
interface Outcome {
  imported?: number
  skipped?: number
  /** Run again later: the conversations it refers to may still arrive. */
  again?: boolean
}

/**
 * Stores the history before Meta gets its answer: it is sent only once. The
 * company comes from the connected number, never from the notice. Throws when
 * it could not be stored, so Meta delivers again.
 */
export async function queueWhatsAppHistory(events: HistoryEvent[]): Promise<number> {
  if (events.length === 0) return 0
  const db = supabaseAdmin()
  const { data: numbers, error } = await db
    .from('whatsapp_config')
    .select('account_id, phone_number_id')
    .in('phone_number_id', [...new Set(events.map((event) => event.phoneNumberId))])
  if (error) throw error
  const accounts = new Map((numbers ?? []).map((row) => [row.phone_number_id as string, row.account_id as string]))
  const rows = new Map<string, Record<string, unknown>>()
  for (const { phoneNumberId, kind, key, payload } of events) {
    const accountId = accounts.get(phoneNumberId)
    if (!accountId) {
      console.warn('[history] notice for a number that is not connected:', phoneNumberId)
      continue
    }
    rows.set(`${phoneNumberId}|${key}`, {
      account_id: accountId, phone_number_id: phoneNumberId, kind, event_key: key, payload,
    })
  }
  if (rows.size === 0) return 0
  const { error: insertError } = await db
    .from('whatsapp_history_events')
    .upsert([...rows.values()], { onConflict: 'account_id,phone_number_id,event_key', ignoreDuplicates: true })
  if (insertError) throw insertError
  return rows.size
}

/** Saves what is due, until the queue is empty or the time is over. */
export async function processWhatsAppHistory(budgetMs = 35_000) {
  const db = supabaseAdmin()
  const stopAt = Date.now() + budgetMs
  let done = 0
  let failed = 0
  while (Date.now() < stopAt) {
    // One at a time: each may carry thousands of messages.
    const { data, error } = await db.rpc('claim_whatsapp_history', { p_limit: 1 })
    if (error) throw error
    const event = ((data ?? []) as QueuedEvent[])[0]
    if (!event) break
    if (await runEvent(event)) done++
    else failed++
  }
  return { done, failed }
}

async function runEvent(event: QueuedEvent): Promise<boolean> {
  const db = supabaseAdmin()
  try {
    const { imported = 0, skipped = 0, again = false } = await handleEvent(event)
    const { error } = await db.from('whatsapp_history_events').update(
      again
        ? {
            status: 'pending', locked_at: null, last_error: null, attempts: event.attempts - 1,
            next_attempt_at: new Date(Date.now() + HOUR).toISOString(),
          }
        : { status: 'done', payload: null, locked_at: null, last_error: null, imported, skipped },
    ).eq('id', event.id)
    if (error) throw error
    if (skipped > 0) console.warn(`[history] ${skipped} old messages without number or date:`, event.id)
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message
    console.error('[history] event failed:', event.id, message)
    await db.from('whatsapp_history_events').update({
      // The content stays: Meta does not send it a second time.
      status: event.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
      locked_at: null,
      last_error: String(message ?? 'erro').slice(0, 500),
      next_attempt_at: new Date(Date.now() + event.attempts ** 2 * 60_000).toISOString(),
    }).eq('id', event.id)
    return false
  }
}

async function handleEvent(event: QueuedEvent): Promise<Outcome> {
  if (!event.payload) return {}
  if (event.kind === 'history') return saveHistory(event, event.payload)
  if (event.kind === 'media') return saveMedia(event, event.payload)
  return nameContacts(event, event.payload)
}

async function saveHistory(event: QueuedEvent, payload: HistoryPayload): Promise<Outcome> {
  const db = supabaseAdmin()
  let imported = 0
  let skipped = 0
  let progress: number | null = null
  let problem: string | null = null
  const threads = []
  for (const chunk of payload.chunks) {
    const error = chunk.errors?.[0]
    if (error) {
      problem = error.code === NOT_SHARED
        ? 'O histórico não foi compartilhado no aplicativo do celular.'
        : (error.message ?? error.title ?? 'A Meta não enviou o histórico.')
    }
    progress = Math.max(progress ?? 0, chunk.metadata?.progress ?? 0)
    for (const thread of chunk.threads ?? []) {
      const read = readThread(thread, payload.own)
      if (!read) skipped += thread.messages?.length ?? 0
      else {
        skipped += read.unreadable
        if (read.messages.length > 0) threads.push(read)
      }
    }
  }
  for (let i = 0; i < threads.length; i += PARALLEL_THREADS) {
    const results = await Promise.all(threads.slice(i, i + PARALLEL_THREADS).map((thread) =>
      db.rpc('import_whatsapp_thread', {
        p_account_id: event.account_id, p_phone: thread.phone, p_name: null, p_messages: thread.messages,
      })))
    for (const { data, error } of results) {
      if (error) throw error
      imported += Number(data ?? 0)
    }
  }
  await saveProgress(event, problem, progress)
  return { imported, skipped }
}

/** Only informative: a failure here must not repeat the import. */
async function saveProgress(event: QueuedEvent, problem: string | null, progress: number | null) {
  const query = supabaseAdmin().from('whatsapp_config')
    .update(problem ? { history_error: problem } : { history_progress: progress, history_error: null })
    .eq('account_id', event.account_id)
    .eq('phone_number_id', event.phone_number_id)
  // Parts arrive out of order: it never goes back.
  const { error } = await (problem
    ? query
    : query.or(`history_progress.is.null,history_progress.lt.${progress ?? 0}`))
  if (error) console.warn('[history] progress not saved:', error.message)
}

async function loadConnection(event: QueuedEvent) {
  const { data, error } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('access_token, connected_at, mirror_inbound_media')
    .eq('account_id', event.account_id)
    .eq('phone_number_id', event.phone_number_id)
    .maybeSingle()
  if (error) throw error
  return data
}

/** The file of a recent message, sent apart from the conversation. */
async function saveMedia(event: QueuedEvent, message: HistoryMessage): Promise<Outcome> {
  const db = supabaseAdmin()
  const { data: saved, error } = await db
    .from('messages')
    .select('id, conversation_id, created_at, media_url, conversations!inner(account_id, channel)')
    .eq('message_id', message.id)
    .eq('conversations.account_id', event.account_id)
    .eq('conversations.channel', 'whatsapp')
    .limit(1)
    .maybeSingle()
  if (error) throw error
  if (!saved) {
    // Meta takes hours to send everything, and the parts come out of order.
    if (Date.now() - new Date(event.created_at).getTime() < 24 * HOUR) return { again: true }
    throw new Error('A mensagem deste arquivo não chegou.')
  }
  if (saved.media_url) return {}

  const connection = await loadConnection(event)
  if (!connection) throw new Error('O número não está mais conectado.')
  const { contentText, mediaUrl, mediaType } = await parseMessageContent(
    message as WhatsAppMessage,
    decrypt(connection.access_token),
    connection.mirror_inbound_media !== false ? { accountId: event.account_id } : null,
  )
  if (!mediaUrl) throw new Error('A Meta não entregou o arquivo.')
  const { error: updateError } = await db.from('messages').update({
    content_type: toContentType(message.type), content_text: contentText, media_url: mediaUrl, media_type: mediaType,
  }).eq('id', saved.id)
  if (updateError) throw updateError
  await db.from('conversations')
    .update({ last_message_text: contentText || `[${message.type}]` })
    .eq('id', saved.conversation_id)
    .eq('last_message_text', MISSING_MEDIA_TEXT)
    .eq('last_message_at', saved.created_at)
  return { imported: 1 }
}

async function nameContacts(event: QueuedEvent, contacts: PhoneContact[]): Promise<Outcome> {
  const { data, error } = await supabaseAdmin().rpc('name_whatsapp_contacts', {
    p_account_id: event.account_id, p_contacts: contacts,
  })
  if (error) throw error
  // The address book arrives before the conversations.
  const connectedAt = (await loadConnection(event))?.connected_at
  return {
    imported: Number(data ?? 0),
    again: !!connectedAt && Date.now() - new Date(connectedAt).getTime() < 24 * HOUR,
  }
}
