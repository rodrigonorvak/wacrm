import { describe, expect, it } from 'vitest'
import type { ControlState } from './ads-control'
import { changeText, parseAmount, planStep } from './ads-budget'

const state = (patch: Partial<ControlState> = {}): ControlState => ({
  level: 'campaign',
  id: '12345',
  accountId: 'act_11111',
  name: 'C',
  on: true,
  status: 'ACTIVE',
  budget: { value: 5000, kind: 'daily' },
  currency: 'BRL',
  units: 100,
  canChange: true,
  ...patch,
})

describe('typed amounts', () => {
  it('reads the Brazilian way of writing money', () => {
    expect(['50', '50,5', 'R$ 1.234,56', '1.500', '12.50'].map(parseAmount)).toEqual([50, 50.5, 1234.56, 1500, 12.5])
  })
  it('refuses what is not clearly an amount', () => {
    expect(['', '0', '-5', 'abc', '1,234.56', '1.23.4', '1,2,3', '5,999'].map(parseAmount)).toEqual(Array(8).fill(null))
  })
  it('shows the change', () => {
    expect([changeText(3000, 5000), changeText(50, 40), changeText(5, 5)]).toEqual(['+67%', '-20%', null])
  })
})

describe('what happens to each one', () => {
  it('skips what is already so', () => {
    expect(planStep(state(), { action: 'activate' }).skip).toBe('Já está ativo.')
    expect(planStep(state(), { action: 'pause' })).toEqual({ skip: null, value: null })
    expect(planStep(state({ on: null }), { action: 'pause' }).skip).toBeTruthy()
    expect(planStep(state({ canChange: false }), { action: 'pause' }).skip).toBeTruthy()
  })
  it('works out the new budget in the units of the currency', () => {
    expect(planStep(state(), { action: 'budget', percent: 20 })).toEqual({ skip: null, value: 6000 })
    expect(planStep(state(), { action: 'budget', percent: -20 })).toEqual({ skip: null, value: 4000 })
    expect(planStep(state(), { action: 'budget', amount: 70.5 })).toEqual({ skip: null, value: 7050 })
    expect(planStep(state({ units: 1 }), { action: 'budget', amount: 7000 })).toEqual({ skip: null, value: 7000 })
  })
  it('stops typing mistakes and items without a budget', () => {
    expect(planStep(state(), { action: 'budget', amount: 5000 }).skip).toContain('10 vezes')
    expect(planStep(state(), { action: 'budget', percent: -100 }).skip).toContain('zerado')
    expect(planStep(state({ budget: null }), { action: 'budget', percent: 5 }).skip).toContain('conjuntos')
  })
})
