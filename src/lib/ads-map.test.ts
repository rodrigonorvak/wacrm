import { describe, expect, it } from 'vitest'

import { clusters, spendByCurrency, sphereSize, topSpend, type MapAccount } from './ads-map'

const account = (id: string, company: string, spend: number | null, currency = 'BRL') =>
  ({ id, name: id, company, spend, currency, group: 'active' }) as MapAccount

describe('responsibility map', () => {
  it('keeps small accounts legible and the biggest one largest', () => {
    expect(sphereSize(null, 0, 1)).toBe(76)
    expect(sphereSize(0, 100, 1)).toBe(76)
    expect(sphereSize(25, 100, 1)).toBe(102)
    expect(sphereSize(100, 100, 1)).toBe(128)
  })

  it('never mixes currencies', () => {
    const list = [account('a', 'X', 10), account('b', 'X', 5), account('c', 'X', 900, 'USD'), account('d', 'X', null)]
    expect(topSpend(list).get('BRL')).toBe(10)
    expect(spendByCurrency(list)).toEqual([
      { currency: 'USD', spend: 900 },
      { currency: 'BRL', spend: 15 },
    ])
  })

  it('splits a crowded area by company without losing accounts', () => {
    const few = [account('a', 'X', 1), account('b', 'Y', 2)]
    expect(clusters(few)).toEqual([{ title: null, accounts: [few[1], few[0]] }])
    const many = Array.from({ length: 100 }, (_, at) => account(`c${at}`, at < 96 ? `E${at % 8}` : `Só ${at}`, at))
    const groups = clusters(many)
    expect(groups.at(-1)?.title).toBe('Outras empresas')
    expect(groups.flatMap((group) => group.accounts)).toHaveLength(100)
  })
})
