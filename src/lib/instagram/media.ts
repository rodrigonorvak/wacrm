import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { MEDIA_MAX_BYTES } from '@/lib/storage/upload-media'
import { mirrorInboundMedia, normalizeMimeType } from '@/lib/whatsapp/mirror-inbound-media'

const META_HOSTS = ['fbsbx.com', 'fbcdn.net', 'cdninstagram.com']
const EXPECTED: Record<string, string[]> = {
  image: ['image/'], video: ['video/'], audio: ['audio/', 'video/mp4'], document: ['application/pdf'],
}

/** Files are only fetched from Meta's own servers, never from an address a message brings. */
export function isMetaMediaUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && !url.username &&
      META_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

async function downloadFromMeta(address: string): Promise<{ buffer: Buffer; contentType: string }> {
  let url = address
  for (let hop = 0; hop < 4; hop++) {
    if (!isMetaMediaUrl(url)) throw new Error('endereço fora da Meta')
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) })
    const next = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && next) {
      url = new URL(next, url).toString()
      continue
    }
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength
      if (size > MEDIA_MAX_BYTES) throw new Error('arquivo maior que o limite')
      chunks.push(chunk)
    }
    return { buffer: Buffer.concat(chunks), contentType: response.headers.get('content-type') ?? '' }
  }
  throw new Error('redirecionamentos demais')
}

/**
 * Copies a received file into the company's private folder: Meta's address
 * stops working after a while. Null = could not keep it.
 */
export async function keepInstagramMedia(input: {
  accountId: string
  messageId: string
  index: number
  kind: string
  url: string
  timestamp: number
}): Promise<{ url: string; mimeType: string } | null> {
  let file: { buffer: Buffer; contentType: string }
  try {
    file = await downloadFromMeta(input.url)
  } catch (error) {
    console.warn('[instagram] media not copied:', error instanceof Error ? error.message : error)
    return null
  }
  const mimeType = normalizeMimeType(file.contentType)
  if (!mimeType || !EXPECTED[input.kind]?.some((prefix) => mimeType.startsWith(prefix))) return null
  // Digits only, like Meta's media ids: the download name hides them.
  const digest = createHash('sha256').update(`${input.messageId}#${input.index}`).digest('hex')
  const mediaId = BigInt(`0x${digest.slice(0, 15)}`).toString().padStart(19, '0')
  const url = await mirrorInboundMedia({
    storage: supabaseAdmin().storage,
    accountId: input.accountId,
    mediaId,
    downloadUrl: input.url,
    accessToken: '',
    mimeType,
    messageTimestamp: Math.floor(input.timestamp / 1000),
    download: async () => file,
  })
  return url ? { url, mimeType } : null
}
