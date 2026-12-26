/** Same text used by ensure_channel_conversation (migration 117). */
export const INSTAGRAM_CONTACT_FALLBACK = 'Contato do Instagram'
/** Time to answer after the person's last message. */
export const INSTAGRAM_WINDOW_MS = 24 * 60 * 60 * 1000
export const INSTAGRAM_TEXT_BYTES = 1000
/** Older comments are not answered on their own. Instagram itself allows 7 days. */
export const INSTAGRAM_COMMENT_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Options under a message (quick replies). */
export const INSTAGRAM_MAX_OPTIONS = 13
export const INSTAGRAM_OPTION_LENGTH = 20

export const INSTAGRAM_FILES: Record<string, { allowed: string[]; hint: string }> = {
  image: { allowed: ['png', 'jpg', 'jpeg'], hint: 'O Instagram aceita fotos em PNG ou JPG.' },
  video: { allowed: ['mp4', 'ogg', 'avi', 'mov', 'webm'], hint: 'O Instagram aceita vídeos em MP4, MOV, AVI, OGG ou WEBM.' },
  audio: { allowed: ['aac', 'm4a', 'wav', 'mp4'], hint: 'O Instagram aceita áudios em M4A, AAC, WAV ou MP4.' },
  document: { allowed: ['pdf'], hint: 'O Instagram só aceita documentos em PDF.' },
}

/** Empty when the address is not valid. */
export function fileExtension(url: string): string {
  try {
    return new URL(url).pathname.split('.').pop()?.toLowerCase() ?? ''
  } catch {
    return ''
  }
}

export const textBytes = (text: string) => new TextEncoder().encode(text).length
