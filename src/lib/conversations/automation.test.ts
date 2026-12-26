import { describe, expect, it } from 'vitest'
import { automationStatus } from './automation'

const now = new Date('2026-12-26T12:00:00Z').getTime()

describe('automationStatus', () => {
  it.each([
    ['active', false, null],
    ['active', false, '2026-12-26T11:59:59Z'],
    ['paused', false, '2026-12-26T12:00:01Z'],
    ['held', true, null],
    ['held', true, '2026-12-26T12:30:00Z'],
  ])('%s', (expected, automation_held, automation_paused_until) => {
    expect(automationStatus({ automation_held, automation_paused_until }, now)).toBe(expected)
  })
})
