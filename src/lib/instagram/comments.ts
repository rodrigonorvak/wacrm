import { supabaseAdmin } from '@/lib/flows/admin-client'
import type { InstagramCommentTriggerConfig } from '@/lib/flows/types'
import { decrypt } from '@/lib/whatsapp/encryption'
import { instagramRequest, InstagramApiError } from './api'
import { markReconnect } from './connection'
import { INSTAGRAM_COMMENT_MAX_AGE_MS } from './constants'
import type { IncomingEvent } from './events'
import { queueInstagramEvents } from './process'

/** "Any post" follows the newest ones: that is where people comment. */
const LATEST_POSTS = 5
const MAX_POSTS = 20

export interface InstagramPost {
  id: string
  caption: string | null
  permalink: string
  thumbnail: string | null
  timestamp: string
}

export async function listInstagramPosts(
  accountId: string, token: string, after?: string, limit = 18,
): Promise<{ posts: InstagramPost[]; after: string | null }> {
  const page = await instagramRequest<{
    data?: { id: string; caption?: string; permalink?: string; thumbnail_url?: string; media_url?: string; timestamp?: string }[]
    paging?: { next?: string; cursors?: { after?: string } }
  }>(`${encodeURIComponent(accountId)}/media`, token, {
    query: {
      fields: 'id,caption,permalink,thumbnail_url,media_url,timestamp',
      limit: String(limit), ...(after ? { after } : {}),
    },
  })
  return {
    posts: (page.data ?? []).map((post) => ({
      id: post.id,
      caption: post.caption ?? null,
      permalink: post.permalink ?? '',
      thumbnail: post.thumbnail_url ?? post.media_url ?? null,
      timestamp: post.timestamp ?? '',
    })),
    after: page.paging?.next ? page.paging.cursors?.after ?? null : null,
  }
}

/** Reads the posts of the live flows. Returns how many comments were found. */
export async function queueRecentComments(): Promise<number> {
  const db = supabaseAdmin()
  const { data: flows, error } = await db
    .from('flows').select('account_id, published_version_id').eq('status', 'active').eq('channel', 'instagram')
  if (error) throw error
  const versionIds = (flows ?? []).map((flow) => flow.published_version_id).filter(Boolean)
  if (versionIds.length === 0) return 0
  const { data: versions, error: versionError } = await db
    .from('flow_versions').select('account_id, trigger_config, created_at')
    .in('id', versionIds).eq('trigger_type', 'instagram_comment')
  if (versionError) throw versionError
  if (!versions?.length) return 0
  const { data: connections, error: connectionError } = await db
    .from('channel_connections')
    .select('id, account_id, external_account_id, access_token_enc')
    .eq('channel', 'instagram').eq('status', 'connected')
    .in('account_id', [...new Set(versions.map((version) => version.account_id as string))])
  if (connectionError) throw connectionError

  const found = await Promise.all((connections ?? []).map(async (connection) => {
    try {
      return await readComments(
        connection.external_account_id, decrypt(connection.access_token_enc),
        versions.filter((version) => version.account_id === connection.account_id),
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
  versions: { trigger_config: Partial<InstagramCommentTriggerConfig>; created_at: string }[],
): Promise<IncomingEvent[]> {
  // Comments made before the flow existed are not answered.
  const since = Math.max(
    Date.now() - INSTAGRAM_COMMENT_MAX_AGE_MS,
    Math.min(...versions.map((version) => new Date(version.created_at).getTime())),
  )
  const posts = new Set(versions.flatMap(({ trigger_config: cfg }) =>
    cfg.posts === 'any' ? [] : (cfg.media ?? []).map(({ id }) => id)))
  if (versions.some(({ trigger_config: cfg }) => cfg.posts === 'any')) {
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
