import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { handleMcp } from '@/lib/ads-mcp/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { clientIp, limitPublicRequest } from '@/lib/shared-rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BODY = 200_000
const PER_MINUTE = 60

const digest = (value: string) => createHash('sha256').update(value).digest()

/** Only the header counts: a token in the address would end up in logs. */
function isAuthorized(request: Request): boolean {
  const expected = process.env.MCP_TOKEN ?? ''
  const sent = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (expected.length < 32 || !sent) return false
  return timingSafeEqual(digest(sent), digest(expected))
}

/** MCP over HTTP, without sessions: one JSON-RPC message, one JSON answer. */
export async function POST(request: Request) {
  const limited = await limitPublicRequest(supabaseAdmin(), 'mcp', clientIp(request), PER_MINUTE)
  if (limited) return limited
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } })
  }

  const body = await request.text()
  if (body.length > MAX_BODY) return NextResponse.json({ error: 'Mensagem grande demais.' }, { status: 413 })
  let message: unknown
  try {
    message = JSON.parse(body)
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido.' } },
      { status: 400 },
    )
  }
  const answer = await handleMcp(message)
  return answer ? NextResponse.json(answer) : new NextResponse(null, { status: 202 })
}
