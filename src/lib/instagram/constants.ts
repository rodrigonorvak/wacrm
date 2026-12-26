/** Same text used by ensure_channel_conversation (migration 117). */
export const INSTAGRAM_CONTACT_FALLBACK = 'Contato do Instagram'
/** Time to answer after the person's last message. */
export const INSTAGRAM_WINDOW_MS = 24 * 60 * 60 * 1000
export const INSTAGRAM_TEXT_BYTES = 1000

export const textBytes = (text: string) => new TextEncoder().encode(text).length
