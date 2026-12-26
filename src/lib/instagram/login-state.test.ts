import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLoginState, isValidLoginState } from './login-state'

const who = { accountId: 'company', userId: 'person' }

describe('login state', () => {
  beforeAll(() => vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64)))
  afterEach(() => vi.useRealTimers())

  it('only accepts who started it, in the same browser', () => {
    const { state, nonce } = createLoginState('company', 'person')
    expect(isValidLoginState(state, nonce, who)).toBe(true)
    expect(isValidLoginState(state, nonce, { ...who, accountId: 'other' })).toBe(false)
    expect(isValidLoginState(state, nonce, { ...who, userId: 'other' })).toBe(false)
    expect(isValidLoginState(state, createLoginState('company', 'person').nonce, who)).toBe(false)
    expect(isValidLoginState(state, undefined, who)).toBe(false)
    expect(isValidLoginState('mexido', nonce, who)).toBe(false)
    expect(isValidLoginState(null, nonce, who)).toBe(false)
  })

  it('expires', () => {
    vi.useFakeTimers()
    const { state, nonce } = createLoginState('company', 'person')
    vi.advanceTimersByTime(16 * 60_000)
    expect(isValidLoginState(state, nonce, who)).toBe(false)
  })
})
