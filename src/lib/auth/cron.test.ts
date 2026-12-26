import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isCronRequest } from './cron'

const rpc = vi.fn(async (_name: string, args: { p_secret: string }) =>
  ({ data: args.p_secret === 'do-banco', error: null }))
const db = () => ({ rpc }) as unknown as SupabaseClient
const request = (headers: Record<string, string> = {}) => new Request('https://crm.test/cron', { headers })

describe('isCronRequest', () => {
  afterEach(() => { vi.unstubAllEnvs(); rpc.mockClear() })

  it('refuses a call without a secret and does not touch the database', async () => {
    expect(await isCronRequest(request(), db)).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('accepts the database secret with nothing configured in the environment', async () => {
    expect(await isCronRequest(request({ 'x-cron-secret': 'do-banco' }), db)).toBe(true)
    expect(await isCronRequest(request({ 'x-cron-secret': 'errada' }), db)).toBe(false)
  })

  it('still accepts the environment secret', async () => {
    vi.stubEnv('CRON_SECRET', 'do-ambiente')
    expect(await isCronRequest(request({ authorization: 'Bearer do-ambiente' }), db)).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses when the database check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } } as never)
    expect(await isCronRequest(request({ 'x-cron-secret': 'do-banco' }), db)).toBe(false)
  })
})
