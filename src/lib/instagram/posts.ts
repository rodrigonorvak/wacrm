import { instagramRequest } from './api'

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

/** The stories on air. They leave this list after 24 hours. */
export async function listInstagramStories(
  accountId: string, token: string,
): Promise<{ id: string; permalink: string; thumbnail: string | null; timestamp: string }[]> {
  const page = await instagramRequest<{
    data?: { id: string; permalink?: string; media_type?: string; thumbnail_url?: string; media_url?: string; timestamp?: string }[]
  }>(`${encodeURIComponent(accountId)}/stories`, token, {
    query: { fields: 'id,permalink,media_type,thumbnail_url,media_url,timestamp' },
  })
  return (page.data ?? []).map((story) => ({
    id: story.id,
    permalink: story.permalink ?? '',
    thumbnail: story.thumbnail_url ?? (story.media_type === 'VIDEO' ? null : story.media_url ?? null),
    timestamp: story.timestamp ?? '',
  }))
}
