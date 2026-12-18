import { describe, expect, it } from 'vitest'
import { prefillBodyParams } from './template-prefill'

describe('prefillBodyParams', () => {
  it('fills the greeted variable with the first name only', () => {
    expect(prefillBodyParams('Olá, {{1}}, {{2}}. Aqui é a Malybo.', [1, 2], ' Rodrigo de Lima '))
      .toEqual(['Rodrigo', ''])
  })

  it('leaves variables that are not a greeting empty', () => {
    expect(prefillBodyParams('O contrato de {{1}} foi gerado.', [1], 'Rodrigo')).toEqual([''])
  })

  it('ignores missing names and phone numbers', () => {
    expect(prefillBodyParams('Olá, {{1}}.', [1], null)).toEqual([''])
    expect(prefillBodyParams('Olá, {{1}}.', [1], '+5524999999999')).toEqual([''])
  })
})
