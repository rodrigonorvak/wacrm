import { after, NextResponse } from 'next/server'
import { parseInstagramWebhook } from '@/lib/instagram/events'
import { processInstagramEvents, queueInstagramEvents } from '@/lib/instagram/process'
import { loadPlatformAppSecrets, matchesPlatformVerifyToken } from '@/lib/whatsapp/platform-app'
import { verifyMetaWebhookSignature } from '@/lib/whatsapp/webhook-signature'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BODY_BYTES = 4 * 1024 * 1024

/** Meta checks the address once, when it is registered in the app. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const token = query.get('hub.verify_token')
  const challenge = query.get('hub.challenge')
  if (query.get('hub.mode') === 'subscribe' && token && challenge && (await matchesPlatformVerifyToken(token))) {
    return new Response(challenge, { headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'forbidden' }, { status: 403 })
}

/**
 * Only signed notices are accepted. They are stored before the answer: if that
 * fails Meta sends them again, and what fails later is retried from the queue.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'too_large' }, { status: 413 })
  }
  const raw = await request.text()
  const signature = request.headers.get('x-hub-signature-256')
  const secrets = signature ? await loadPlatformAppSecrets() : []
  if (!secrets.some((secret) => verifyMetaWebhookSignature(raw, signature, secret))) {
    console.warn('[instagram] rejected notice with invalid signature')
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 })
  }

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
  }
  try {
    const queued = await queueInstagramEvents(parseInstagramWebhook(body))
    if (queued > 0) {
      after(async () => {
        try {
          await processInstagramEvents()
        } catch (error) {
          console.error('[instagram] processing stopped:', error instanceof Error ? error.message : error)
        }
      })
    }
  } catch (error) {
    console.error('[instagram] could not store notices:', (error as { message?: string })?.message ?? error)
    return NextResponse.json({ error: 'not_stored' }, { status: 500 })
  }
  return NextResponse.json({ status: 'received' })
}
