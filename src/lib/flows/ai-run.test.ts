import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/config', () => ({ loadAiConfig: vi.fn() }))
vi.mock('@/lib/ai/generate', () => ({ generateReply: vi.fn() }))
vi.mock('@/lib/ai/knowledge', () => ({ retrieveKnowledge: vi.fn() }))
vi.mock('@/lib/ai/usage', () => ({ logAiUsage: vi.fn() }))

import { aiPrompt, readTurn } from './ai-run'
import { aiStepOf } from './logic'

const step = aiStepOf({ goal: 'Saber a escola', collect: [{ id: 'e', label: 'Nome da escola', save_to: null, var_key: 'escola' }] })

describe('the answer of the AI', () => {
  it('reads the JSON even with text around it', () => {
    const turn = readTurn('Claro!\n```json\n{"message":" Oi ","status":"done","found":{"e":"Colégio Sol","x":"1"}}\n```', step)
    expect(turn).toMatchObject({ message: 'Oi', status: 'done' })
    expect([...turn!.found]).toEqual([['e', 'Colégio Sol']])
  })

  it('never passes on something else', () => {
    for (const answer of ['Oi, tudo bem?', '{"message":"oi"}', '{"message":"","status":"going"}', '{quebrado}', '[]']) expect(readTurn(answer, step)).toBeNull()
  })

  it('ignores what is not a value', () => {
    expect(readTurn('{"message":"ok","status":"going","found":{"e":{"a":1}}}', step)!.found.size).toBe(0)
    expect(readTurn('{"message":"ok","status":"going","found":{"e":null,"__proto__":"x"}}', step)!.found.size).toBe(0)
  })
})

it('tells the AI what is already known', () => {
  const prompt = aiPrompt(step, { company: null, knowledge: [], channel: 'WhatsApp', known: { escola: 'Sol' } })
  expect(prompt).toContain('"e": Nome da escola (já sabemos: Sol)')
})
