import { describe, expect, it } from 'vitest'
import { actionProblem, actionProblems, actionsOf, needsPerson, newAction, stopsFlow, upgradeTagStep } from './actions'
import {
  connectLogicSlot, evenPaths, logicProblems, logicSlots, meetsStepCondition, nextAllowed, pickPath, setPercent, stepConditions, steadyRoll, waitEnd,
  type ConditionFacts, type StepCondition,
} from './logic'

const now = Date.parse('2026-12-26T15:00:00Z') // Saturday, 12:00 in Brasília
const facts = (extra: Partial<ConditionFacts> = {}): ConditionFacts => ({
  contact: { fields: { name: 'José', email: '' }, tags: new Set(['t1']), values: new Map([['f1', '42']]) } as never,
  vars: { cidade: 'João Pessoa' }, stages: new Set(['s1']), lastMessageAt: now - 3 * 3_600_000, windowOpen: true, now, ...extra,
})
const is = (subject: StepCondition['subject'], key: string, operator: StepCondition['operator'], value?: string) => meetsStepCondition({ subject, key, operator, value }, facts())
const paths = (...percents: number[]) => percents.map((percent, i) => ({ id: `p${i}`, percent, next_node_key: '' }))
const steps = new Set(['a', 'b'])

describe('conditions', () => {
  it('compares each subject', () => {
    expect(is('tag', 't1', 'present')).toBe(true)
    expect(is('tag', 't1', 'absent')).toBe(false)
    expect(is('system_field', 'name', 'equals', 'jose')).toBe(true)
    expect(is('system_field', 'email', 'absent')).toBe(true)
    expect(is('custom_field', 'f1', 'greater', '40')).toBe(true)
    expect(is('custom_field', 'f1', 'less', '40')).toBe(false)
    expect(is('var', 'cidade', 'contains', 'joao')).toBe(true)
    expect(is('var', 'outra', 'absent')).toBe(true)
    expect(is('deal_stage', 's1', 'present')).toBe(true)
    expect(is('last_message', 'hours', 'less', '4')).toBe(true)
    expect(is('last_message', 'minutes', 'greater', '181')).toBe(false)
    expect(is('window_open', '', 'absent')).toBe(false)
  })

  it('is false without what it needs to know', () => {
    expect(is('tag', '', 'absent')).toBe(false)
    expect(meetsStepCondition({ subject: 'last_message', key: 'hours', operator: 'greater', value: '1' }, facts({ lastMessageAt: null }))).toBe(false)
    expect(is('ig_followers', '', 'less', '10')).toBe(false)
  })

  it('reads the steps made when there was only one', () => {
    expect(stepConditions({ subject: 'contact_field', subject_key: 'email', operator: 'present', true_next: 'a' }))
      .toEqual({ match: 'all', conditions: [{ subject: 'system_field', key: 'email', operator: 'present' }], true_next: 'a', false_next: '' })
    expect(stepConditions({ subject: 'instagram_follows' }).conditions).toEqual([{ subject: 'ig_follows', key: '', operator: 'present' }])
    // Once edited, what is new wins over what was left there.
    expect(stepConditions({ subject: 'tag', subject_key: 'x', conditions: [] }).conditions).toEqual([])
  })
})

describe('randomizer', () => {
  it('always adds up to 100', () => {
    for (const wanted of [0, 1, 33, 50, 99, 100, 250, NaN]) {
      const next = setPercent(paths(50, 30, 20), 'p0', wanted)
      expect(next.reduce((sum, { percent }) => sum + percent, 0)).toBe(100)
      expect(next.every(({ percent }) => percent >= 0)).toBe(true)
    }
    expect(evenPaths(paths(0, 0, 0)).map(({ percent }) => percent)).toEqual([34, 33, 33])
  })

  it('respects the shares, and keeps the same person on the same way', () => {
    expect(pickPath(paths(0, 100), 0)?.id).toBe('p1')
    expect(pickPath(paths(50, 50), 49.9)?.id).toBe('p0')
    const count = Array.from({ length: 4000 }, (_, i) => pickPath(paths(20, 80), steadyRoll(`contato-${i}`))!.id).filter((id) => id === 'p0').length
    expect(count / 4000).toBeGreaterThan(0.17)
    expect(count / 4000).toBeLessThan(0.23)
    expect(steadyRoll('x')).toBe(steadyRoll('x'))
  })

  it('connects each exit', () => {
    const raw = { paths: paths(50, 50) }
    const next = { ...raw, ...connectLogicSlot('randomizer', raw, 'path:p1', 'a') }
    expect(logicSlots('randomizer', next).map(({ target }) => target)).toEqual(['', 'a'])
    expect(connectLogicSlot('randomizer', raw, 'path:zz', 'a')).toBeNull()
  })
})

describe('wait', () => {
  const iso = (time: number | null) => (time === null ? null : new Date(time).toISOString())
  const work = { from: '09:00', to: '18:00', days: [1, 2, 3, 4, 5] }

  it('goes from seconds to a year', () => {
    expect(waitEnd({ amount: 30, unit: 'seconds' }, now)).toBe(now + 30_000)
    expect(waitEnd({ amount: 365, unit: 'days' }, now)).toBe(now + 365 * 86_400_000)
    expect(waitEnd({ amount: 366, unit: 'days' }, now)).toBeNull()
    expect(waitEnd({ amount: 0, unit: 'days' }, now)).toBeNull()
  })

  it('waits for a date, in the time of Brasília', () => {
    const fixed = (day: string) => iso(waitEnd({ mode: 'date', date: { source: 'fixed', day, time: '09:30', field_id: '' } }, now))
    expect(fixed('2026-12-31')).toBe('2026-12-31T12:30:00.000Z')
    expect(fixed('2026-02-31')).toBeNull()
    expect(fixed('2020-01-01')).toBe(iso(now))
    const field = (value?: string) => iso(waitEnd({ mode: 'date', date: { source: 'custom_field', day: '', time: '09:00', field_id: 'f' } }, now, value))
    expect(field('31/12/2026')).toBe('2026-12-31T12:00:00.000Z')
    expect(field('nada')).toBe(iso(now))
    expect(field()).toBe(iso(now))
  })

  it('continues only in the allowed hours', () => {
    expect(iso(nextAllowed(now, work))).toBe('2026-12-28T12:00:00.000Z')
    const monday = Date.parse('2026-12-28T15:00:00Z')
    expect(nextAllowed(monday, work)).toBe(monday)
    expect(iso(nextAllowed(Date.parse('2026-12-28T21:00:00Z'), work))).toBe('2026-12-29T12:00:00.000Z')
    // Friday night goes on until Saturday morning.
    const night = { from: '22:00', to: '06:00', days: [5] }
    const saturday = Date.parse('2026-12-26T08:00:00Z')
    expect(nextAllowed(saturday, night)).toBe(saturday)
    expect(iso(nextAllowed(now, night))).toBe('2027-01-02T01:00:00.000Z')
    expect(waitEnd({ amount: 1, unit: 'hours', hours: { ...work, days: [] } }, now)).toBeNull()
  })
})

describe('what is missing', () => {
  const fields = (type: string, raw: Record<string, unknown>, channel: 'whatsapp' | 'instagram' = 'whatsapp') =>
    logicProblems(type, raw, channel, steps).filter(({ severity }) => severity === 'error').map(({ field }) => field)

  it('points at the field', () => {
    expect(fields('condition', { conditions: [] })).toEqual(['conditions', 'true_next', 'false_next'])
    const follows = { conditions: [{ subject: 'ig_follows', key: '', operator: 'present' }], true_next: 'a', false_next: 'b' }
    expect(fields('condition', follows)).toEqual(['conditions'])
    expect(fields('condition', follows, 'instagram')).toEqual([])
    expect(fields('randomizer', { paths: paths(50, 40) })).toEqual(['paths'])
    expect(fields('start_flow', {})).toEqual(['flow_id'])
    expect(fields('ai', { goal: '', done_next: 'zz' })).toEqual(['goal', 'done_next'])
    expect(fields('ai', { goal: 'x', collect: [{ id: '1', label: 'Fone', save_to: { type: 'system', key: 'phone' } }] })).toEqual(['collect'])
    expect(fields('note', { text: 'a'.repeat(641) })).toEqual(['text'])
  })
})

describe('actions', () => {
  it('says what is missing in each one', () => {
    for (const kind of ['open_conversation', 'close_conversation', 'pause_bot'] as const) expect(actionProblem(newAction(kind), 'whatsapp')).toBeNull()
    for (const kind of ['add_tag', 'remove_tag', 'set_field', 'clear_field', 'webhook', 'assign_conversation', 'notify', 'create_deal', 'move_deal', 'assign_seller', 'meta_event'] as const) {
      expect(actionProblem(newAction(kind), 'whatsapp')).toBeTruthy()
    }
    const phone = { id: '1', kind: 'set_field', field: { type: 'system', key: 'phone' }, value: '83' } as const
    expect(actionProblem(phone, 'whatsapp')).toBeTruthy()
    expect(actionProblem(phone, 'instagram')).toBeNull()
    expect(actionProblem({ id: '1', kind: 'webhook', url: 'file:///etc/passwd', save: [] }, 'whatsapp')).toBeTruthy()
  })

  it('ends the flow when the robots are paused', () => {
    const config = { actions: [newAction('pause_bot'), newAction('open_conversation')], next_node_key: 'a' }
    expect(stopsFlow(config)).toBe(true)
    expect(actionProblems(config, 'whatsapp', steps).map(({ field }) => field)).toEqual(['actions.0', 'next_node_key'])
  })

  it('keeps the tag of the older step', () => {
    expect(actionsOf({ ...upgradeTagStep({ mode: 'remove', tag_id: 't', next_node_key: 'a' }) })).toMatchObject({ actions: [{ kind: 'remove_tag', tag_id: 't' }], next_node_key: 'a' })
  })

  it('leaves sales and appointments to people', () => {
    expect(needsPerson({ name: 'Matrícula paga' })).toBe(true)
    expect(needsPerson({ name: 'Visita', stage_type: 'schedule' })).toBe(true)
    expect(needsPerson({ name: 'Em atendimento', stage_type: null })).toBe(false)
  })
})
