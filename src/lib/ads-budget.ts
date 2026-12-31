import type { ControlState } from '@/lib/ads-control'

/** Reads an amount typed in Portuguese ("1.234,56", "R$ 50"). Null when it is not one. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/[^\d.,-]/g, '')
  const plain = clean.includes(',')
    ? /^(\d+|\d{1,3}(\.\d{3})+),\d{0,2}$/.test(clean)
      ? clean.replace(/\./g, '').replace(',', '.')
      : null
    : /^\d{1,3}(\.\d{3})+$/.test(clean)
      ? clean.replace(/\./g, '')
      : /^\d+(\.\d{1,2})?$/.test(clean)
        ? clean
        : null
  const value = plain === null ? 0 : Number(plain)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** "+67%", "-20%". Null when there is no change to show. */
export function changeText(before: number, after: number): string | null {
  const percent = before > 0 ? Math.round((after / before - 1) * 100) : 0
  return percent === 0 ? null : `${percent > 0 ? '+' : ''}${percent}%`
}

/** A bigger jump is far more likely a typing mistake than a decision. */
export const MAX_INCREASE = 10

export const NO_PERMISSION =
  'Este portfólio foi conectado sem a permissão de alterar. O dono precisa conectá-lo de novo em Portfólios.'

export type Wanted =
  | { action: 'pause' | 'activate' }
  /** An amount in the currency, or a percentage over what each one has. */
  | { action: 'budget'; amount: number }
  | { action: 'budget'; percent: number }

/** What will happen to one item: the new budget in Meta's units, or why it stays as it is. */
export type Step = { skip: string } | { skip: null; value: number | null }

export function planStep(state: ControlState, wanted: Wanted): Step {
  if (!state.canChange) return { skip: NO_PERMISSION }
  if (wanted.action !== 'budget') {
    if (state.on === null) return { skip: 'Foi arquivado ou excluído.' }
    if (state.on === (wanted.action === 'activate')) return { skip: state.on ? 'Já está ativo.' : 'Já está pausado.' }
    return { skip: null, value: null }
  }
  const { budget } = state
  if (!budget) {
    return { skip: state.level === 'campaign' ? 'O orçamento fica nos conjuntos.' : 'O orçamento fica na campanha.' }
  }
  const value = Math.round(
    'amount' in wanted ? wanted.amount * state.units : budget.value * (1 + wanted.percent / 100),
  )
  if (value <= 0) return { skip: 'O valor ficaria zerado.' }
  if (value === budget.value) return { skip: 'Já tem este valor.' }
  if (value > budget.value * MAX_INCREASE) return { skip: `Passa de ${MAX_INCREASE} vezes o valor atual.` }
  return { skip: null, value }
}
