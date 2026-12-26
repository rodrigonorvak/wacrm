import { pauseAutomationForAgent } from '@/lib/conversations/automation'
import { reopenClosedConversation } from '@/lib/conversations/reopen'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { dispatchCommentToFlows, dispatchInboundToFlows } from '@/lib/flows/engine'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getInstagramProfile, InstagramApiError } from './api'
import { markReconnect } from './connection'
import { INSTAGRAM_COMMENT_MAX_AGE_MS } from './constants'
import {
  eventMid, flowInput, messageParts, partPreview, type IncomingEvent, type InstagramMessagingEvent,
} from './events'
import { liveCommentTriggers, resolveNextPosts, waitsForPost } from './live-triggers'
import { keepInstagramMedia } from './media'

const MAX_ATTEMPTS = 6
/** Time for the CRM to save what it has just sent, before its copy is judged. */
const ECHO_WAIT_MS = 5_000
/** An automatic answer to something older than this would sound out of place. */
const FLOW_MAX_AGE_MS = 60 * 60 * 1000
const DELETED_TEXT = 'Mensagem apagada'

interface Connection {
  id: string
  account_id: string
  status: string
  external_account_id: string
  username: string | null
  access_token_enc: string
  connected_by: string | null
}
interface QueuedEvent {
  id: string
  connection_id: string
  account_id: string
  payload: InstagramMessagingEvent | null
  attempts: number
  created_at: string
}

/**
 * Stores the events of a delivery. The company comes from the connected
 * account, never from the notice. Throws when nothing could be stored, so
 * Meta delivers again.
 */
export async function queueInstagramEvents(events: IncomingEvent[]): Promise<number> {
  if (events.length === 0) return 0
  const db = supabaseAdmin()
  const { data: connections, error } = await db
    .from('channel_connections')
    .select('id, account_id, external_account_id')
    .eq('channel', 'instagram')
    .in('external_account_id', [...new Set(events.map((event) => event.externalAccountId))])
  if (error) throw error
  const byAccount = new Map((connections ?? []).map((row) => [row.external_account_id as string, row]))
  const rows = new Map<string, Record<string, unknown>>()
  for (const event of events) {
    const connection = byAccount.get(event.externalAccountId)
    if (!connection) continue
    rows.set(`${connection.id}|${event.key}`, {
      connection_id: connection.id,
      account_id: connection.account_id,
      event_key: event.key,
      payload: event.payload,
    })
  }
  if (rows.size === 0) return 0
  const { error: insertError } = await db
    .from('channel_events')
    .upsert([...rows.values()], { onConflict: 'connection_id,event_key', ignoreDuplicates: true })
  if (insertError) throw insertError
  return rows.size
}

/** Handles what is due, until the queue is empty or the time is over. */
export async function processInstagramEvents(budgetMs = 40_000) {
  const db = supabaseAdmin()
  const stopAt = Date.now() + budgetMs
  let done = 0
  let failed = 0
  let waiting = false
  while (Date.now() < stopAt) {
    const { data, error } = await db.rpc('claim_channel_events', { p_limit: 5 })
    if (error) throw error
    const events = ((data ?? []) as QueuedEvent[])
    if (events.length === 0) {
      if (!waiting || Date.now() + ECHO_WAIT_MS >= stopAt) break
      waiting = false
      await new Promise((resolve) => setTimeout(resolve, ECHO_WAIT_MS))
      continue
    }
    // In order: an answer has to find the message it refers to.
    for (const event of events) {
      const result = await runEvent(event)
      if (result === 'done') done++
      else if (result === 'failed') failed++
      else waiting = true
    }
  }
  return { done, failed }
}

async function runEvent(event: QueuedEvent): Promise<'done' | 'failed' | 'waiting'> {
  const db = supabaseAdmin()
  try {
    const { data: connection, error } = await db
      .from('channel_connections')
      .select('id, account_id, status, external_account_id, username, access_token_enc, connected_by')
      .eq('id', event.connection_id)
      .eq('account_id', event.account_id)
      .maybeSingle()
    if (error) throw error
    if (connection?.external_account_id && event.payload) {
      const readyAt = new Date(event.created_at).getTime() + ECHO_WAIT_MS
      if (Date.now() < readyAt && (await isUnknownEcho(connection as Connection, event.payload))) {
        const { error: waitError } = await db.from('channel_events').update({
          status: 'pending', locked_at: null, attempts: event.attempts - 1,
          next_attempt_at: new Date(readyAt).toISOString(),
        }).eq('id', event.id)
        if (waitError) throw waitError
        return 'waiting'
      }
      if (event.payload.comment) await handleComment(connection as Connection, event.id, event.payload)
      else await handleEvent(connection as Connection, event.payload)
      await db.from('channel_connections')
        .update({ last_event_at: new Date().toISOString() }).eq('id', connection.id)
    }
    const { error: doneError } = await db.from('channel_events')
      .update({ status: 'done', payload: null, locked_at: null, last_error: null }).eq('id', event.id)
    if (doneError) throw doneError
    return 'done'
  } catch (error) {
    const message = error instanceof Error ? error.message : (error as { message?: string })?.message
    console.error('[instagram] event failed:', event.id, message)
    const over = event.attempts >= MAX_ATTEMPTS
    await db.from('channel_events').update({
      status: over ? 'failed' : 'pending',
      ...(over ? { payload: null } : {}),
      locked_at: null,
      last_error: String(message ?? 'erro').slice(0, 500),
      next_attempt_at: new Date(Date.now() + event.attempts ** 2 * 30_000).toISOString(),
    }).eq('id', event.id)
    return 'failed'
  }
}

/**
 * Someone commented on a post. Only what a live flow asks for is kept: the
 * other comments leave nothing in the CRM.
 */
async function handleComment(connection: Connection, eventId: string, event: InstagramMessagingEvent) {
  const { id, text, parent_id: parentId, from, media, live } = event.comment!
  // Answers inside a thread stay out: the company's own are there.
  if (parentId || !from?.id || from.id === connection.external_account_id) return
  if (from.username && from.username === connection.username) return
  if (Date.now() - (event.timestamp || Date.now()) > INSTAGRAM_COMMENT_MAX_AGE_MS) return
  const db = supabaseAdmin()
  if (!live) {
    // The comment can arrive before the post was written down as the next one.
    const waiting = (await liveCommentTriggers(connection.account_id)).filter(waitsForPost)
    if (waiting.length > 0) await resolveNextPosts(connection.external_account_id, decrypt(connection.access_token_enc), waiting)
  }
  await dispatchCommentToFlows({
    accountId: connection.account_id,
    userId: connection.connected_by ?? '',
    comment: { id, text: text ?? '', live, mediaIds: [media?.id, media?.original_media_id].filter((item): item is string => !!item) },
    openConversation: async () => {
      const opened = await openConversation(connection, from.id!, null, { name: null, username: from.username ?? null })
      return { contactId: opened.contact_id, conversationId: opened.conversation_id }
    },
    // From here on it is never repeated: people must not get the same answer twice.
    beforeSend: async (conversationId) => {
      const { error } = await db.from('channel_events')
        .update({ status: 'done', payload: null, locked_at: null }).eq('id', eventId)
      if (error) throw error
      const { error: messageError } = await db.from('messages').upsert({
        conversation_id: conversationId, sender_type: 'customer', content_type: 'text', status: 'delivered',
        content_text: `Comentou ${live ? 'no seu ao vivo' : 'na sua publicação'}: ${text ?? ''}`.trim(),
        message_id: `comment:${id}`, created_at: eventTime(event),
      }, { onConflict: 'conversation_id,message_id', ignoreDuplicates: true })
      if (messageError) console.error('[instagram] comment not saved:', messageError.message)
    },
  })
}

async function handleEvent(connection: Connection, event: InstagramMessagingEvent) {
  const own = connection.external_account_id
  // Messages the company sends to itself are only tests of the connection.
  if (event.message?.is_self || event.sender?.id === event.recipient?.id) return
  if (event.message?.is_deleted) return removeMessage(connection, event.message.mid!)
  if (event.message_edit?.mid) return editMessage(connection, event.message_edit.mid, event.message_edit.text)
  if (event.reaction?.mid) return saveReaction(connection, event)
  if (event.read?.mid) return markRead(connection, event.read.mid)
  if (!event.message && !event.postback && !event.referral) return

  // Notices can arrive out of order: a message already taken back is not saved,
  // and one taken back while it was being saved is erased.
  const mid = event.message?.mid
  if (mid && (await wasRemoved(connection, mid))) return
  if (event.message?.is_echo || event.sender?.id === own) await saveEcho(connection, event)
  else await saveInbound(connection, event)
  if (mid && (await wasRemoved(connection, mid))) await removeMessage(connection, mid)
}

/** A message of the company that the CRM does not know: maybe it is still being saved. */
async function isUnknownEcho(connection: Connection, event: InstagramMessagingEvent): Promise<boolean> {
  const { message } = event
  if (!message?.mid || message.is_deleted || message.is_self || event.sender?.id === event.recipient?.id) return false
  if (!message.is_echo && event.sender?.id !== connection.external_account_id) return false
  return !(await findMessage(connection, message.mid))
}

async function wasRemoved(connection: Connection, mid: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin()
    .from('channel_events').select('id')
    .eq('connection_id', connection.id).eq('event_key', `deleted:${mid}`).maybeSingle()
  if (error) throw error
  return !!data
}

async function findMessage(connection: Connection, mid: string) {
  const { data, error } = await supabaseAdmin()
    .from('messages')
    .select('id, conversation_id, created_at, conversations!inner(account_id, contact_id, channel)')
    .eq('message_id', mid)
    .eq('conversations.account_id', connection.account_id)
    .eq('conversations.channel', 'instagram')
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as { id: string; conversation_id: string; created_at: string } | null
}

async function openConversation(
  connection: Connection,
  userId: string,
  inboundAt: string | null,
  /** What the notice already told. Instagram gives the profile only after the person writes. */
  given?: { name: string | null; username: string | null },
) {
  const db = supabaseAdmin()
  const { data: known, error } = await db
    .from('contact_channel_identities')
    .select('username')
    .eq('account_id', connection.account_id)
    .eq('channel', 'instagram')
    .eq('external_account_id', connection.external_account_id)
    .eq('external_user_id', userId)
    .maybeSingle()
  if (error) throw error

  let profile: { name: string | null; username: string | null } = given ?? { name: null, username: null }
  if (!given && !known?.username && connection.status !== 'reconnect') {
    try {
      profile = await getInstagramProfile(userId, decrypt(connection.access_token_enc))
    } catch (profileError) {
      // The message matters more than the name: it is filled in later.
      if (profileError instanceof InstagramApiError && profileError.needsReconnect) {
        await markReconnect(connection.id, profileError)
      }
      console.warn('[instagram] profile not available')
    }
  }
  const { data, error: openError } = await db.rpc('ensure_channel_conversation', {
    p_account_id: connection.account_id,
    p_channel: 'instagram',
    p_external_account_id: connection.external_account_id,
    p_external_user_id: userId,
    p_username: profile.username,
    p_name: profile.name,
    p_inbound_at: inboundAt,
  }).single()
  if (openError) throw openError
  return data as { contact_id: string; conversation_id: string; conversation_status: string }
}

/** Saves each part once. Returns the preview of the last new one, or null. */
async function saveParts(
  connection: Connection,
  event: InstagramMessagingEvent,
  conversationId: string,
  values: Record<string, unknown>,
  sentAt: string,
): Promise<string | null> {
  const db = supabaseAdmin()
  const mid = eventMid(event)
  const parentMid = event.message?.reply_to?.mid
  const parent = parentMid ? await findMessage(connection, parentMid) : null
  let preview: string | null = null
  for (const [index, part] of messageParts(event).entries()) {
    const messageId = index === 0 ? mid : `${mid}#${index}`
    const { data: saved, error: lookupError } = await db
      .from('messages').select('id').eq('conversation_id', conversationId).eq('message_id', messageId).maybeSingle()
    if (lookupError) throw lookupError
    if (saved) continue
    const media = part.mediaUrl
      ? await keepInstagramMedia({
          accountId: connection.account_id, messageId: mid, index, kind: part.contentType,
          url: part.mediaUrl, timestamp: new Date(sentAt).getTime(),
        })
      : null
    const { data: rows, error } = await db.from('messages').upsert({
      conversation_id: conversationId,
      content_type: part.contentType,
      content_text: part.text,
      media_url: media?.url ?? null,
      media_type: media?.mimeType ?? null,
      interactive_reply_id: part.interactiveReplyId,
      message_id: messageId,
      reply_to_message_id: parent?.id ?? null,
      // Keeps the parts in order.
      created_at: new Date(new Date(sentAt).getTime() + index).toISOString(),
      ...values,
    }, { onConflict: 'conversation_id,message_id', ignoreDuplicates: true }).select('id')
    if (error) throw error
    if (rows?.length) preview = partPreview(part)
  }
  return preview
}

const eventTime = (event: InstagramMessagingEvent) =>
  new Date(Math.min(event.timestamp || Date.now(), Date.now())).toISOString()

async function saveInbound(connection: Connection, event: InstagramMessagingEvent) {
  const db = supabaseAdmin()
  const sentAt = eventTime(event)
  const opened = await openConversation(connection, event.sender!.id!, sentAt)
  const { count: earlier, error: countError } = await db.from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', opened.conversation_id)
    .eq('sender_type', 'customer')
    // Commenting on a post or opening a link is not writing to the company.
    .not('message_id', 'like', 'comment:%')
    .not('message_id', 'like', 'referral:%')
  if (countError) throw countError
  const preview = await saveParts(
    connection, event, opened.conversation_id, { sender_type: 'customer', status: 'delivered' }, sentAt,
  )
  if (preview === null) return
  const { error } = await db.rpc('bump_conversation_on_inbound', {
    p_conversation_id: opened.conversation_id,
    p_last_message_text: preview,
  })
  if (error) throw error
  await reopenClosedConversation(db, { id: opened.conversation_id, status: opened.conversation_status })

  const message = flowInput(event)
  if (!message || Date.now() - new Date(sentAt).getTime() > FLOW_MAX_AGE_MS) return
  // Taken back while it was being saved: nothing to answer.
  if (event.message?.mid && (await wasRemoved(connection, event.message.mid))) return
  // Never throws, and is not repeated: the message above is already saved.
  await dispatchInboundToFlows({
    accountId: connection.account_id,
    userId: connection.connected_by ?? '',
    contactId: opened.contact_id,
    conversationId: opened.conversation_id,
    channel: 'instagram',
    message,
    isFirstInboundMessage: (earlier ?? 0) === 0,
  })
}

/** Sent by the company outside the CRM: Instagram's own app or another tool. */
async function saveEcho(connection: Connection, event: InstagramMessagingEvent) {
  const db = supabaseAdmin()
  if (!event.message?.mid) return
  // What the CRM sent also comes back as an echo.
  if (await findMessage(connection, event.message.mid)) return
  const sentAt = eventTime(event)
  const opened = await openConversation(connection, event.recipient!.id!, null)
  const preview = await saveParts(
    connection, event, opened.conversation_id,
    { sender_type: 'agent', status: 'sent', sent_from_phone: true }, sentAt,
  )
  if (preview === null) return
  await pauseAutomationForAgent(db, connection.account_id, opened.conversation_id)
  // Late notice: if the person already wrote again, it still needs an answer.
  const { count } = await db.from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', opened.conversation_id)
    .eq('sender_type', 'customer')
    .gt('created_at', sentAt)
  if ((count ?? 0) > 0) return
  const { error } = await db.from('conversations')
    .update({ last_message_text: preview, last_message_at: sentAt, unread_count: 0 })
    .eq('id', opened.conversation_id)
  if (error) throw error
}

/** Someone took the message back: the CRM cannot keep it either. */
async function removeMessage(connection: Connection, mid: string) {
  const db = supabaseAdmin()
  // Still waiting in the queue: never save it.
  await db.from('channel_events')
    .update({ status: 'done', payload: null })
    .eq('connection_id', connection.id).eq('event_key', `message:${mid}`).neq('status', 'done')
  const found = await findMessage(connection, mid)
  if (!found) return
  const pattern = `${mid.replace(/[\\%_]/g, '\\$&')}#%`
  const { data: extra, error: extraError } = await db.from('messages')
    .select('id, media_url').eq('conversation_id', found.conversation_id).like('message_id', pattern)
  if (extraError) throw extraError
  const { data: first, error: firstError } = await db.from('messages')
    .select('media_url').eq('id', found.id).single()
  if (firstError) throw firstError

  const prefix = '/api/whatsapp/inbound-media/'
  const files = [first, ...(extra ?? [])]
    .map((row) => row.media_url as string | null)
    .filter((url): url is string => !!url?.startsWith(prefix))
    .map((url) => url.slice(prefix.length).split('/').map(decodeURIComponent).join('/'))
    .filter((path) => path.startsWith(`account-${connection.account_id}/`))
  if (files.length > 0) {
    const { error } = await db.storage.from('chat-inbound').remove(files)
    if (error) throw error
  }
  if (extra?.length) {
    const { error } = await db.from('messages').delete().in('id', extra.map((row) => row.id))
    if (error) throw error
  }
  await replaceText(found, {
    content_type: 'text', content_text: DELETED_TEXT, media_url: null, media_type: null, interactive_reply_id: null,
  }, DELETED_TEXT)
}

async function editMessage(connection: Connection, mid: string, text: string | undefined) {
  const found = text ? await findMessage(connection, mid) : null
  if (found) await replaceText(found, { content_text: text }, text!)
}

async function replaceText(
  message: { id: string; conversation_id: string },
  patch: Record<string, unknown>,
  preview: string,
) {
  const db = supabaseAdmin()
  const { error } = await db.from('messages').update(patch).eq('id', message.id)
  if (error) throw error
  const { data: last } = await db.from('messages').select('id')
    .eq('conversation_id', message.conversation_id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (last?.id === message.id) {
    await db.from('conversations').update({ last_message_text: preview }).eq('id', message.conversation_id)
  }
}

async function saveReaction(connection: Connection, event: InstagramMessagingEvent) {
  // The company's own reactions are saved when the CRM sends them.
  if (event.sender?.id === connection.external_account_id) return
  const db = supabaseAdmin()
  const found = await findMessage(connection, event.reaction!.mid!)
  if (!found) return
  const contactId = (found as unknown as { conversations: { contact_id: string } }).conversations.contact_id
  if (event.reaction!.action === 'unreact') {
    const { error } = await db.from('message_reactions').delete()
      .eq('message_id', found.id).eq('actor_type', 'customer').eq('actor_id', contactId)
    if (error) throw error
    return
  }
  const { error } = await db.from('message_reactions').upsert({
    message_id: found.id,
    conversation_id: found.conversation_id,
    actor_type: 'customer',
    actor_id: contactId,
    emoji: event.reaction!.emoji || '❤️',
  }, { onConflict: 'message_id,actor_type,actor_id' })
  if (error) throw error
}

/** Reading a message means the earlier ones were read too. */
async function markRead(connection: Connection, mid: string) {
  const found = await findMessage(connection, mid)
  if (!found) return
  const { error } = await supabaseAdmin().from('messages')
    .update({ status: 'read' })
    .eq('conversation_id', found.conversation_id)
    .in('sender_type', ['agent', 'bot'])
    .in('status', ['sent', 'delivered'])
    .lte('created_at', found.created_at)
  if (error) throw error
}
