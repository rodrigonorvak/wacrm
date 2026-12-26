import { timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Accepts the secret of an external scheduler (environment) or the one the
 * database scheduler sends (migration 116).
 */
export async function isCronRequest(request: Request, db: () => SupabaseClient): Promise<boolean> {
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const supplied = [bearer, request.headers.get('x-cron-secret')]
    .filter((secret): secret is string => Boolean(secret))
  const expected = [process.env.CRON_SECRET, process.env.AUTOMATION_CRON_SECRET]
    .filter((secret): secret is string => Boolean(secret))

  for (const secret of supplied) {
    if (expected.some((value) => sameSecret(secret, value))) return true
    const { data, error } = await db().rpc('is_cron_secret', { p_secret: secret })
    if (error) console.error('[cron] secret check failed:', error.message)
    if (data === true) return true
  }
  return false
}
