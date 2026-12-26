import { randomBytes, timingSafeEqual } from 'node:crypto'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'

export const LOGIN_COOKIE = 'crm.instagram_login'
export const LOGIN_MINUTES = 15

interface LoginState {
  accountId: string
  userId: string
  nonce: string
  expiresAt: number
}

/**
 * Ties the return from Meta to who started it: same company, same person and
 * same browser. Without it a link could attach someone else's account here.
 */
export function createLoginState(accountId: string, userId: string) {
  const nonce = randomBytes(24).toString('base64url')
  const state = encrypt(JSON.stringify({
    accountId, userId, nonce, expiresAt: Date.now() + LOGIN_MINUTES * 60_000,
  } satisfies LoginState))
  return { state, nonce }
}

export function isValidLoginState(
  state: string | null,
  cookieNonce: string | undefined,
  who: { accountId: string; userId: string },
): boolean {
  if (!state || !cookieNonce) return false
  try {
    const parsed = JSON.parse(decrypt(state)) as LoginState
    const expected = Buffer.from(parsed.nonce)
    const received = Buffer.from(cookieNonce)
    return (
      expected.length === received.length &&
      timingSafeEqual(expected, received) &&
      parsed.expiresAt > Date.now() &&
      parsed.accountId === who.accountId &&
      parsed.userId === who.userId
    )
  } catch {
    return false
  }
}
