import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

/**
 * Per-minute limit counted in the database, so it holds across Vercel
 * instances. The key (IP, token) is stored only as a hash. If the
 * database fails, the in-memory limit still applies and real people are
 * not locked out. Returns the 429 response, or null to go on.
 */
export async function limitPublicRequest(
  db: SupabaseClient,
  scope: string,
  identity: string,
  perMinute: number,
): Promise<NextResponse | null> {
  const key = `${scope}:${createHash('sha256').update(identity).digest('hex')}`;
  let allowed = checkRateLimit(key, { limit: perMinute, windowMs: 60_000 }).success;
  if (allowed) {
    const { data, error } = await db.rpc('hit_rate_limit', { p_key: key, p_window_seconds: 60 });
    if (error) console.error('[rate-limit]', error.message);
    else allowed = Number(data) <= perMinute;
  }
  if (allowed) return null;
  return NextResponse.json(
    { error: 'Muitas tentativas. Aguarde um minuto.' },
    { status: 429, headers: { 'Retry-After': '60' } },
  );
}
