import { addDays, todayIso } from './money';

export const BILLING_TYPES = ['UNDEFINED', 'BOLETO', 'PIX', 'CREDIT_CARD'] as const;
export type BillingType = (typeof BILLING_TYPES)[number];

export const BILLING_LABELS: Record<BillingType, string> = {
  UNDEFINED: 'Cliente escolhe (boleto, Pix ou cartão)',
  BOLETO: 'Boleto',
  PIX: 'Pix',
  CREDIT_CARD: 'Cartão de crédito',
};

/** The payment agreed at the sale (the amount sent to the campaign). */
export interface FirstPayment {
  amount: number;
  /** It already is the first monthly fee, so that month is not charged again. */
  counts_as_first: boolean;
  /** null = already paid; a date = agreed for later. */
  due_date: string | null;
  /** Split in two: the second part. */
  second: { value: number; due_date: string } | null;
  /** Charge on Asaas whatever is still open. */
  charge: boolean;
}

export interface PriceGoal {
  value: number;
  text: string;
  /** Set when the seller confirms it: the full fee applies from then on. */
  reached_at?: string | null;
}

/** What the seller types after moving the card to "Pago". */
export interface ContractTerms {
  monthly_value: number;
  /** Contract length in months (total charges, intro ones included). Ignored when open_ended. */
  months: number;
  /** No end date: charged every month until someone ends it. */
  open_ended?: boolean;
  /** First day of the contract. */
  start_date?: string;
  /** Due date of the first monthly fee still to be charged. The day repeats. */
  first_due_date: string;
  billing_type: BillingType;
  /** Optional different first installments (e.g. 3x de R$ 500). */
  intro: { count: number; value: number } | null;
  /** Lower fee until the client reaches a goal (e.g. "20 matrículas"). */
  goal?: PriceGoal | null;
  first_payment?: FirstPayment | null;
  notes: string;
}

/** What the client types on the contract form. Stored encrypted. */
export interface ClientData {
  person_type: 'PF' | 'PJ';
  name: string;
  document: string;
  /** Of the person, or of the company's legal representative. Optional. */
  rg?: string;
  legal_rep_name: string;
  legal_rep_cpf: string;
  /** Of the person, or of the legal representative (YYYY-MM-DD). Missing on older forms. */
  birth_date?: string;
  email: string;
  phone: string;
  postal_code: string;
  address: string;
  address_number: string;
  complement: string;
  province: string;
  city: string;
  state: string;
}

export type ContractStatus =
  | 'awaiting_form'
  | 'sending_to_sign'
  | 'awaiting_signatures'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'canceled';

export const STATUS_LABELS: Record<ContractStatus, string> = {
  awaiting_form: 'Aguardando o cliente preencher',
  sending_to_sign: 'Gerando o contrato',
  awaiting_signatures: 'Aguardando assinaturas',
  finalizing: 'Criando cobrança e acesso',
  completed: 'Concluído',
  failed: 'Precisa de atenção',
  canceled: 'Cancelado',
};

export interface ContractEvent {
  at: string;
  step: string;
  ok: boolean;
  detail?: string;
}

const onlyDigits = (value: string) => value.replace(/\D/g, '');

export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

export function isValidCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cnpj[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

function str(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Client answers are one line each, so nobody can add clauses to the contract. */
function line(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Asaas refuses charges below R$ 5; better to know before signing. */
const MIN_CHARGE = 5;
const MIN_CHARGE_ERROR = 'O Asaas só aceita cobranças a partir de R$ 5,00.';

export function parseTerms(raw: unknown): { terms?: ContractTerms; error?: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const monthly = num(input.monthly_value);
  const openEnded = input.open_ended === true;
  const rawIntro = input.intro as Record<string, unknown> | null | undefined;
  const months = openEnded
    ? (rawIntro ? Math.trunc(Number(rawIntro.count)) || 0 : 0) + 1
    : Math.trunc(Number(input.months));
  const start = input.start_date ? str(input.start_date, 10) : todayIso();
  const first = str(input.first_due_date, 10);
  const billing = BILLING_TYPES.includes(input.billing_type as BillingType)
    ? (input.billing_type as BillingType)
    : 'UNDEFINED';
  if (!(monthly > 0)) return { error: 'Informe o valor da mensalidade.' };
  if (monthly < MIN_CHARGE) return { error: MIN_CHARGE_ERROR };
  if (!(months >= 1 && months <= 120)) return { error: 'O prazo deve ser de 1 a 120 meses.' };
  if (!isIsoDate(first)) return { error: 'Informe a data do próximo vencimento.' };
  if (!isIsoDate(start)) return { error: 'Informe a data de início do contrato.' };
  let intro: ContractTerms['intro'] = null;
  if (rawIntro) {
    const count = Math.trunc(Number(rawIntro.count));
    const value = num(rawIntro.value);
    if (!(count >= 1 && count < months)) {
      return { error: 'As parcelas especiais devem ser menos que o prazo total.' };
    }
    if (count > 24) return { error: 'As parcelas especiais podem ser até 24.' };
    if (!(value > 0)) return { error: 'Informe o valor das parcelas especiais.' };
    if (value < MIN_CHARGE) return { error: MIN_CHARGE_ERROR };
    intro = { count, value };
  }
  let goal: PriceGoal | null = null;
  const rawGoal = input.goal as Record<string, unknown> | null | undefined;
  if (rawGoal) {
    if (intro) return { error: 'Escolha desconto por meses ou até bater a meta, não os dois.' };
    const value = num(rawGoal.value);
    const text = line(rawGoal.text, 200).replace(/\.+$/, '');
    if (!(value > 0)) return { error: 'Informe o valor até bater a meta.' };
    if (value < MIN_CHARGE) return { error: MIN_CHARGE_ERROR };
    if (value === monthly) return { error: 'O valor até a meta deve ser diferente da mensalidade normal.' };
    if (!text) return { error: 'Informe a meta para o valor mudar (ex.: 20 matrículas).' };
    goal = { value, text, reached_at: null };
  }
  let firstPayment: FirstPayment | null = null;
  const rawFirst = input.first_payment as Record<string, unknown> | null | undefined;
  if (rawFirst) {
    const amount = num(rawFirst.amount);
    if (!(amount > 0)) return { error: 'Informe o valor do primeiro pagamento.' };
    const due = rawFirst.due_date ? str(rawFirst.due_date, 10) : null;
    if (due !== null && !isIsoDate(due)) return { error: 'Informe a data combinada do primeiro pagamento.' };
    let second: FirstPayment['second'] = null;
    const rawSecond = rawFirst.second as Record<string, unknown> | null | undefined;
    if (rawSecond) {
      const value = num(rawSecond.value);
      const date = str(rawSecond.due_date, 10);
      if (!(value > 0 && value < amount)) return { error: 'A 1ª parte deve ser maior que zero e menor que o total.' };
      if (!isIsoDate(date)) return { error: 'Informe a data da 2ª parte.' };
      if (due !== null && date <= due) return { error: 'A 2ª parte deve vencer depois da 1ª.' };
      second = { value, due_date: date };
    }
    const charge = rawFirst.charge !== false;
    const open = [...(due !== null ? [amount - (second?.value ?? 0)] : []), ...(second ? [second.value] : [])];
    if (charge && open.some((value) => value < MIN_CHARGE)) return { error: MIN_CHARGE_ERROR };
    firstPayment = { amount, counts_as_first: rawFirst.counts_as_first === true, due_date: due, second, charge };
  }
  return {
    terms: {
      monthly_value: monthly,
      months,
      open_ended: openEnded,
      start_date: start,
      first_due_date: first,
      billing_type: billing,
      intro,
      goal,
      first_payment: firstPayment,
      notes: str(input.notes, 2000),
    },
  };
}

/** "31/12/1990" → "1990-12-31"; null when it is not a real adult birth date. */
export function parseBirthDate(value: string, today = todayIso()): string | null {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  if (!isIsoDate(iso)) return null;
  const years = Number(today.slice(0, 4)) - Number(match[3]) - (today.slice(5) < iso.slice(5) ? 1 : 0);
  return years >= 16 && years <= 110 ? iso : null;
}

export function parseClientData(raw: unknown): { data?: ClientData; error?: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const personType = input.person_type === 'PJ' ? 'PJ' : 'PF';
  const birthDate = parseBirthDate(str(input.birth_date, 10));
  const data: ClientData = {
    person_type: personType,
    name: line(input.name),
    document: onlyDigits(str(input.document, 30)),
    rg: line(input.rg, 40),
    legal_rep_name: line(input.legal_rep_name),
    legal_rep_cpf: onlyDigits(str(input.legal_rep_cpf, 20)),
    birth_date: birthDate ?? undefined,
    email: str(input.email).toLowerCase(),
    phone: onlyDigits(str(input.phone, 30)),
    postal_code: onlyDigits(str(input.postal_code, 12)),
    address: line(input.address),
    address_number: line(input.address_number, 20),
    complement: line(input.complement, 100),
    province: line(input.province, 100),
    city: line(input.city, 100),
    state: str(input.state, 2).toUpperCase(),
  };
  if (data.name.length < 3) return { error: personType === 'PJ' ? 'Informe a razão social.' : 'Informe o nome completo.' };
  if (personType === 'PF' && !isValidCpf(data.document)) return { error: 'CPF inválido.' };
  if (personType === 'PJ') {
    if (!isValidCnpj(data.document)) return { error: 'CNPJ inválido.' };
    if (data.legal_rep_name.length < 3) return { error: 'Informe o nome do responsável legal.' };
    if (!isValidCpf(data.legal_rep_cpf)) return { error: 'CPF do responsável inválido.' };
  }
  if (!birthDate) return { error: personType === 'PJ' ? 'Confira a data de nascimento do responsável.' : 'Confira a data de nascimento.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return { error: 'E-mail inválido.' };
  if (data.phone.length < 10 || data.phone.length > 13) return { error: 'WhatsApp inválido (com DDD).' };
  if (data.postal_code.length !== 8) return { error: 'CEP inválido.' };
  if (!data.address || !data.address_number || !data.city || data.state.length !== 2) {
    return { error: 'Preencha o endereço completo.' };
  }
  return { data };
}

export function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDocument(doc: string): string {
  if (doc.length === 11) return doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (doc.length === 14) return doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return doc;
}

export function formatDateBr(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Adds months keeping the day (clamped to the month's last day). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** "6 meses" or "prazo indeterminado". */
export function describeLength(terms: Pick<ContractTerms, 'months' | 'open_ended'>): string {
  return terms.open_ended ? 'prazo indeterminado' : `${terms.months} ${terms.months === 1 ? 'mês' : 'meses'}`;
}

/** Last day of a fixed-term contract (27/07 + 6 months = 26/01). */
export function endDate(start: string, months: number): string {
  return addDays(addMonths(start, months), -1);
}
