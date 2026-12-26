import crypto from 'node:crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'

/** Requests Meta sends when someone removes the app or asks to erase their data. */
export type MetaRequestKind = 'deletion' | 'deauthorize'

export interface MetaDataRequest {
  id: string
  code: string
  kind: MetaRequestKind
  status: 'received' | 'done'
  created_at: string
  completed_at: string | null
}

const COLUMNS = 'id, code, kind, status, created_at, completed_at'
const CODE = /^[A-Z0-9]{12}$/
// No letters or numbers that look alike: people type this code.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function newCode(): string {
  return Array.from({ length: 12 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')
}

/** The person behind a signed_request, or null when no app of ours signed it. */
export function readSignedRequest(signed: string, secrets: string[]): { userId: string } | null {
  const [signature, payload, ...rest] = signed.split('.')
  if (!signature || !payload || rest.length > 0) return null
  const received = Buffer.from(signature, 'base64url')
  const valid = secrets.some((secret) => {
    const expected = crypto.createHmac('sha256', secret).update(payload).digest()
    return received.length === expected.length && crypto.timingSafeEqual(received, expected)
  })
  if (!valid) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      algorithm?: unknown
      user_id?: unknown
    } | null
    if (String(data?.algorithm).toUpperCase() !== 'HMAC-SHA256') return null
    const userId = String(data?.user_id ?? '')
    return /^\d{1,40}$/.test(userId) ? { userId } : null
  } catch {
    return null
  }
}

/** Erases the accesses this person gave. The token goes with the row. */
async function eraseConnections(metaUserId: string): Promise<number> {
  const db = supabaseAdmin()
  let removed = 0
  for (const table of ['channel_connections', 'meta_ads_connections']) {
    const { data, error } = await db.from(table).delete().eq('meta_user_id', metaUserId).select('account_id')
    if (error) throw error
    removed += data?.length ?? 0
  }
  return removed
}

/**
 * Stores the request before acting, so nothing asked is lost. A repeated notice
 * keeps its code and finishes what was left.
 */
export async function receiveMetaRequest(
  kind: MetaRequestKind,
  signed: string,
  metaUserId: string,
): Promise<MetaDataRequest> {
  const db = supabaseAdmin()
  const hash = crypto.createHash('sha256').update(`${kind}:${signed}`).digest('hex')
  const { data: created, error } = await db.from('meta_data_requests').upsert(
    { kind, code: newCode(), request_hash: hash, meta_user_id: metaUserId },
    { onConflict: 'request_hash', ignoreDuplicates: true },
  ).select('id')
  if (error) throw error
  const { data, error: readError } = await db
    .from('meta_data_requests').select(COLUMNS).eq('request_hash', hash).single()
  if (readError) throw readError
  const request = data as MetaDataRequest
  if (request.status === 'done') return request

  const removed = await eraseConnections(metaUserId)
  // Nobody recognized: a deletion waits for a person. A removed app has nothing else to do.
  if (removed === 0 && kind === 'deletion') {
    if (created?.length) await warnOwners(request.code)
    return request
  }
  return finish(request.id, { removed_connections: removed })
}

/** Best effort: the request is already stored and shown in Settings, Apps. */
async function warnOwners(code: string): Promise<void> {
  const db = supabaseAdmin()
  const { data: owners } = await db
    .from('platform_admins').select('user_id').eq('role', 'super_admin').eq('active', true)
  const { data: profiles } = await db
    .from('profiles').select('user_id, account_id').in('user_id', (owners ?? []).map((owner) => owner.user_id))
  const rows = (profiles ?? []).filter((profile) => profile.account_id).map((profile) => ({
    account_id: profile.account_id,
    user_id: profile.user_id,
    type: 'platform_message',
    title: 'Pedido de exclusão de dados',
    body: `A Meta enviou o pedido ${code} e o CRM não reconheceu a conexão. Resolva em até 15 dias em Configurações, Apps.`,
  }))
  if (rows.length === 0) return
  const { error } = await db.from('notifications').insert(rows)
  if (error) console.error('[meta] could not warn about a deletion request:', error.message)
}

async function finish(id: string, patch: Record<string, unknown>): Promise<MetaDataRequest> {
  const { data, error } = await supabaseAdmin()
    .from('meta_data_requests')
    .update({ ...patch, status: 'done', meta_user_id: null, completed_at: new Date().toISOString() })
    .eq('id', id)
    .select(COLUMNS)
    .single()
  if (error) throw error
  return data as MetaDataRequest
}

/** For the public page: only the state, never who asked. */
export async function findDeletionRequest(code: string): Promise<MetaDataRequest | null> {
  const clean = code.trim().toUpperCase()
  if (!CODE.test(clean)) return null
  const { data, error } = await supabaseAdmin()
    .from('meta_data_requests').select(COLUMNS).eq('code', clean).eq('kind', 'deletion').maybeSingle()
  if (error) throw error
  return data as MetaDataRequest | null
}

/** Deletions no connection matched, for the platform owner to solve. */
export async function listPendingDeletions() {
  const { data, error } = await supabaseAdmin()
    .from('meta_data_requests')
    .select('id, code, meta_user_id, created_at')
    .eq('kind', 'deletion')
    .eq('status', 'received')
    .order('created_at', { ascending: true })
    .limit(100)
  if (error) throw error
  return data ?? []
}

export async function resolveDeletion(id: string, userId: string): Promise<void> {
  await finish(id, { resolved_by: userId })
}

const MAX_BODY_BYTES = 32 * 1024

/** Reads and checks what Meta posted. Null when it is not from Meta. */
export async function readMetaCallback(
  request: Request,
  secrets: () => Promise<string[]>,
): Promise<{ signed: string; userId: string } | null> {
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return null
  const signed = new URLSearchParams(raw).get('signed_request')
  if (!signed) return null
  const person = readSignedRequest(signed, await secrets())
  return person ? { signed, userId: person.userId } : null
}
