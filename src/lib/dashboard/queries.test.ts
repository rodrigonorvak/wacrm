import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { loadConversationsSeries } from './queries'

it('counts every message when there are more than the API returns at once', async () => {
  const rows = Array.from({ length: 2300 }, () => ({ created_at: new Date().toISOString(), sender_type: 'customer' }))
  const range = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }))
  const query: Record<string, unknown> = { range }
  for (const name of ['from', 'select', 'gte', 'order']) query[name] = () => query
  const series = await loadConversationsSeries(query as unknown as SupabaseClient, 7)
  expect(series.reduce((sum, day) => sum + day.incoming, 0)).toBe(2300)
  expect(range).toHaveBeenCalledTimes(3)
})
