import { supabaseAdmin } from '@/lib/flows/admin-client'
import { flowTriggers, type FlowTrigger } from '@/lib/flows/triggers'
import type { FlowTriggerType, InstagramCommentTriggerConfig } from '@/lib/flows/types'
import { listInstagramPosts, type InstagramPost } from './posts'

/** One comment trigger that is live. */
export interface LiveCommentTrigger {
  accountId: string
  flowId: string
  triggerId: string
  config: Partial<InstagramCommentTriggerConfig>
  publishedAt: string
}

/** The comment triggers of the live flows, of one company or of all. */
export async function liveCommentTriggers(accountId?: string): Promise<LiveCommentTrigger[]> {
  const db = supabaseAdmin()
  let query = db.from('flows').select('published_version_id').eq('status', 'active').eq('channel', 'instagram')
  if (accountId) query = query.eq('account_id', accountId)
  const { data: flows, error } = await query
  if (error) throw error
  const ids = (flows ?? []).map((flow) => flow.published_version_id).filter(Boolean)
  if (ids.length === 0) return []
  const { data: versions, error: versionError } = await db
    .from('flow_versions').select('flow_id, account_id, published_at, trigger_type, trigger_config, triggers').in('id', ids)
  if (versionError) throw versionError
  return (versions ?? []).flatMap((version) =>
    flowTriggers(version as { trigger_type: FlowTriggerType; trigger_config: Record<string, unknown>; triggers: FlowTrigger[] })
      .filter(({ type }) => type === 'instagram_comment')
      .map(({ id, config }) => ({
        accountId: version.account_id as string, flowId: version.flow_id as string, triggerId: id,
        config: config as Partial<InstagramCommentTriggerConfig>, publishedAt: version.published_at as string,
      })))
}

export const waitsForPost = ({ config }: Pick<LiveCommentTrigger, 'config'>) =>
  config.posts === 'next' && !config.media?.length

const MAX_PAGES = 4

/** The first post after a date, or null while there is none. */
async function firstPostAfter(externalId: string, token: string, since: number): Promise<InstagramPost | null> {
  let first: InstagramPost | null = null
  let after: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const { posts, after: next } = await listInstagramPosts(externalId, token, after, 50)
    // Newest first.
    for (const post of posts) {
      if (new Date(post.timestamp).getTime() <= since) return first
      first = post
    }
    if (!next) return first
    after = next
  }
  return first
}

/** "Next post" triggers: writes down the post once it is published. Changes the list it receives. */
export async function resolveNextPosts(externalId: string, token: string, triggers: LiveCommentTrigger[]) {
  for (const trigger of triggers.filter(waitsForPost)) {
    const found = await firstPostAfter(externalId, token, new Date(trigger.config.since ?? trigger.publishedAt).getTime())
    if (!found) continue
    const post = { id: found.id, caption: found.caption?.slice(0, 120) ?? null, permalink: found.permalink }
    const { error } = await supabaseAdmin().rpc('set_flow_next_post', {
      p_account_id: trigger.accountId, p_flow_id: trigger.flowId, p_trigger_id: trigger.triggerId, p_post: post,
    })
    if (error) throw error
    trigger.config = { ...trigger.config, media: [post] }
  }
}
