import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { instagramRequest, InstagramApiError } from './api'
import { markReconnect } from './connection'
import { INSTAGRAM_COMMENT_MAX_AGE_MS } from './constants'
import type { IncomingEvent } from './events'
import { liveCommentTriggers, resolveNextPosts, type LiveCommentTrigger } from './live-triggers'
import { listInstagramPosts } from './posts'
import { queueInstagramEvents } from './process'

/** "Any post" follows the newest ones: that is where people comment. */
const LATEST_POSTS = 5
const MAX_POSTS = 20

/** Reads the posts of the live flows. Returns how many comments were found. */
export async function queueRecentComments(): Promise<number> {
  const db = supabaseAdmin()
  const triggers = await liveCommentTriggers()
  if (triggers.length === 0) return 0
  const { data: connections, error: connectionError } = await db
    .from('channel_connections')
    .select('id, account_id, external_account_id, access_token_enc, created_at')
    .eq('channel', 'instagram').eq('status', 'connected')
    .in('account_id', [...new Set(triggers.map((trigger) => trigger.accountId))])
  if (connectionError) throw connectionError

  const found = await Promise.all((connections ?? []).map(async (connection) => {
    try {
      return await readComments(
        connection.external_account_id, decrypt(connection.access_token_enc),
        triggers.filter((trigger) => trigger.accountId === connection.account_id),
        new Date(connection.created_at).getTime(),
      )
    } catch (readError) {
      if (readError instanceof InstagramApiError && readError.needsReconnect) {
        await markReconnect(connection.id, readError)
      }
      console.error('[instagram] could not read comments:', readError instanceof Error ? readError.message : readError)
      return []
    }
  }))
  return queueInstagramEvents(found.flat())
}

async function readComments(
  accountId: string, token: string,
  triggers: LiveCommentTrigger[],
  connectedAt: number,
): Promise<IncomingEvent[]> {
  await resolveNextPosts(accountId, token, triggers)
  // Comments made before the flow existed are not answered, nor the ones from
  // before the account was connected: connecting again must not repeat answers.
  const since = Math.max(
    Date.now() - INSTAGRAM_COMMENT_MAX_AGE_MS,
    connectedAt,
    Math.min(...triggers.map((trigger) => new Date(trigger.publishedAt).getTime())),
  )
  const posts = new Set(triggers.flatMap(({ config: cfg }) =>
    cfg.posts === 'any' ? [] : (cfg.media ?? []).map(({ id }) => id)))
  if (triggers.some(({ config: cfg }) => cfg.posts === 'any')) {
    for (const post of (await listInstagramPosts(accountId, token, undefined, LATEST_POSTS)).posts) posts.add(post.id)
  }
  const events: IncomingEvent[] = []
  for (const post of [...posts].slice(0, MAX_POSTS)) {
    let page
    try {
      page = await instagramRequest<{
        data?: { id: string; text?: string; timestamp?: string; parent_id?: string; from?: { id?: string; username?: string } }[]
      }>(`${encodeURIComponent(post)}/comments`, token, {
        query: { fields: 'id,text,timestamp,parent_id,from', limit: '50' },
      })
    } catch (error) {
      // A deleted post must not stop the others.
      if (error instanceof InstagramApiError && (error.needsReconnect || error.temporary)) throw error
      continue
    }
    for (const comment of page.data ?? []) {
      const timestamp = new Date(comment.timestamp ?? 0).getTime()
      if (timestamp < since) continue
      events.push({
        externalAccountId: accountId,
        key: `comment:${comment.id}`,
        payload: {
          timestamp,
          comment: { id: comment.id, text: comment.text, parent_id: comment.parent_id, from: comment.from, media: { id: post } },
        },
      })
    }
  }
  return events
}
