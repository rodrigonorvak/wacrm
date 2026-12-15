import { addMonths, formatBrl, formatDateBr, type ContractTerms } from './types';

export interface ScheduledCharge {
  /** Stable id used to never create the same charge twice. */
  key: string;
  label: string;
  value: number;
  /** null = already paid at the sale. */
  due_date: string | null;
  /** Created on Asaas after both signatures. */
  asaas: boolean;
  /** Same amount every month until the end: goes as one subscription. */
  recurring: boolean;
}

/** Every payment of the contract, in order. */
export function contractSchedule(terms: ContractTerms): ScheduledCharge[] {
  const charges: ScheduledCharge[] = [];
  const first = terms.first_payment ?? null;
  const counts = first?.counts_as_first === true;
  if (first) {
    const name = counts ? '1ª mensalidade' : 'Entrada';
    const total = Math.round(first.amount * 100);
    const second = first.second ? Math.round(first.second.value * 100) : 0;
    charges.push({
      key: 'e1',
      label: first.second ? `${name} (parte 1 de 2)` : name,
      value: (total - second) / 100,
      due_date: first.due_date,
      asaas: first.due_date !== null && first.charge,
      recurring: false,
    });
    if (first.second) {
      charges.push({
        key: 'e2',
        label: `${name} (parte 2 de 2)`,
        value: second / 100,
        due_date: first.second.due_date,
        asaas: first.charge,
        recurring: false,
      });
    }
  }
  const start = counts ? 2 : 1;
  for (let month = start; month <= terms.months; month++) {
    const special = !!terms.intro && month <= terms.intro.count;
    charges.push({
      key: `m${month}`,
      label: `${month}ª mensalidade`,
      value: special ? terms.intro!.value : terms.monthly_value,
      due_date: addMonths(terms.first_due_date, month - start),
      asaas: true,
      recurring: !special,
    });
  }
  return charges;
}

export interface AsaasPlan {
  singles: { key: string; label: string; value: number; dueDate: string }[];
  subscription: { value: number; nextDueDate: string; maxPayments: number } | null;
}

/**
 * What to create on Asaas. If signing took longer than the first due
 * dates, those charges are due today and the monthly day is kept.
 */
export function asaasPlan(terms: ContractTerms, today: string): AsaasPlan {
  const plan: AsaasPlan = { singles: [], subscription: null };
  const recurring: { value: number; due: string }[] = [];
  for (const charge of contractSchedule(terms)) {
    if (!charge.asaas || !charge.due_date) continue;
    if (charge.recurring && charge.due_date >= today) {
      recurring.push({ value: charge.value, due: charge.due_date });
      continue;
    }
    plan.singles.push({
      key: charge.key,
      label: charge.label,
      value: charge.value,
      dueDate: charge.due_date < today ? today : charge.due_date,
    });
  }
  if (recurring.length) {
    plan.subscription = { value: recurring[0].value, nextDueDate: recurring[0].due, maxPayments: recurring.length };
  }
  return plan;
}

/** Earliest date still to be received from the first payment. */
export function pendingFirstPayment(terms: ContractTerms): string | null {
  const first = terms.first_payment;
  return first?.due_date ?? first?.second?.due_date ?? null;
}

/** Contract sentence about the payment agreed at the sale. */
export function describeFirstPayment(terms: ContractTerms): string {
  const first = terms.first_payment;
  if (!first) return '';
  const what = first.counts_as_first ? ', referente à 1ª mensalidade' : ', referente à contratação';
  if (first.second) {
    const one = formatBrl(contractSchedule(terms)[0].value);
    const partOne = first.due_date ? `${one} até ${formatDateBr(first.due_date)}` : `${one} já pagos na contratação`;
    return `O primeiro pagamento, de ${formatBrl(first.amount)}${what}, é dividido em duas partes: ${partOne} e ${formatBrl(first.second.value)} até ${formatDateBr(first.second.due_date)}.`;
  }
  return first.due_date
    ? `O primeiro pagamento, de ${formatBrl(first.amount)}${what}, será feito até ${formatDateBr(first.due_date)}.`
    : `Valor já pago na contratação: ${formatBrl(first.amount)}${what}.`;
}
