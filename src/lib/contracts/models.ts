import type { SupabaseClient } from '@supabase/supabase-js';
import { templateProblem } from './template';
import { BILLING_TYPES, type BillingType } from './types';

/** What a model fills in for the seller. Everything stays editable. */
export interface ModelDefaults {
  monthly_value: number | null;
  months: number;
  billing_type: BillingType;
  intro: { count: number; value: number } | null;
  open_ended?: boolean;
  /** Lower fee until a goal is reached. */
  goal?: { value: number; text: string } | null;
  /** First payment split in two, the second one N days later. */
  split_days: number | null;
  notes: string;
}

export interface ContractModel {
  id: string;
  name: string;
  defaults: ModelDefaults;
  /** Empty = the main contract text. */
  body: string;
}

export const MODEL_COLUMNS = 'id, name, defaults, body';

const BASE: ModelDefaults = {
  monthly_value: 1600,
  months: 6,
  billing_type: 'UNDEFINED',
  intro: null,
  open_ended: false,
  goal: null,
  split_days: null,
  notes: '',
};

const STARTERS: { name: string; defaults: ModelDefaults }[] = [
  { name: 'Prazo determinado', defaults: BASE },
  { name: 'Prazo indeterminado', defaults: { ...BASE, open_ended: true } },
  { name: 'Desconto nos 3 primeiros meses', defaults: { ...BASE, intro: { count: 3, value: 1000 } } },
  { name: 'Primeiro mês parcelado em 2x', defaults: { ...BASE, split_days: 15 } },
  { name: 'Valor menor até bater a meta', defaults: { ...BASE, goal: { value: 1000, text: '20 matrículas' } } },
];

export function parseModel(raw: unknown): { model?: Omit<ContractModel, 'id'>; error?: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const d = (input.defaults ?? {}) as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
  if (!name) return { error: 'Dê um nome ao modelo.' };
  const monthly = d.monthly_value === null || d.monthly_value === undefined ? null : Number(d.monthly_value);
  if (monthly !== null && !(monthly >= 5 && monthly < 10_000_000)) return { error: 'Confira o valor da mensalidade.' };
  const openEnded = d.open_ended === true;
  const months = openEnded ? Math.trunc(Number(d.months)) || 6 : Math.trunc(Number(d.months));
  if (!(months >= 1 && months <= 120)) return { error: 'O prazo deve ser de 1 a 120 meses.' };
  let intro: ModelDefaults['intro'] = null;
  if (d.intro) {
    const i = d.intro as Record<string, unknown>;
    const count = Math.trunc(Number(i.count));
    const value = Number(i.value);
    if (!(count >= 1 && (openEnded || count < months) && count <= 24)) {
      return { error: 'Os meses com valor diferente devem ser menos que o prazo (até 24).' };
    }
    if (!(value >= 5 && value < 10_000_000)) return { error: 'Confira o valor dos primeiros meses.' };
    intro = { count, value };
  }
  let goal: ModelDefaults['goal'] = null;
  if (d.goal) {
    if (intro) return { error: 'Escolha desconto por meses ou até bater a meta, não os dois.' };
    const g = d.goal as Record<string, unknown>;
    const value = Number(g.value);
    const text = typeof g.text === 'string' ? g.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (!(value >= 5 && value < 10_000_000)) return { error: 'Confira o valor até bater a meta.' };
    if (!text) return { error: 'Informe a meta (ex.: 20 matrículas).' };
    goal = { value, text };
  }
  let split: number | null = null;
  if (d.split_days !== null && d.split_days !== undefined) {
    split = Math.trunc(Number(d.split_days));
    if (!(split >= 1 && split <= 120)) return { error: 'A 2ª parte deve ser de 1 a 120 dias depois.' };
  }
  const body = typeof input.body === 'string' ? input.body.trim().slice(0, 40_000) : '';
  const problem = body ? templateProblem(body) : null;
  if (problem) return { error: `Texto do contrato: ${problem}` };
  return {
    model: {
      name,
      body,
      defaults: {
        monthly_value: monthly,
        months,
        billing_type: BILLING_TYPES.includes(d.billing_type as BillingType) ? (d.billing_type as BillingType) : 'UNDEFINED',
        intro,
        open_ended: openEnded,
        goal,
        split_days: split,
        notes: typeof d.notes === 'string' ? d.notes.trim().slice(0, 2000) : '',
      },
    },
  };
}

/** The account's models; the first visit creates the starters. */
export async function listModels(db: SupabaseClient, accountId: string): Promise<ContractModel[]> {
  const read = async () => {
    const { data, error } = await db
      .from('contract_models')
      .select(MODEL_COLUMNS)
      .eq('account_id', accountId)
      .order('position')
      .order('created_at');
    if (error) throw new Error(`contract_models: ${error.message}`);
    return data as ContractModel[];
  };
  const models = await read();
  if (models.length) return models;
  const { error } = await db.from('contract_models').upsert(
    STARTERS.map((starter, position) => ({ ...starter, position, account_id: accountId })),
    { onConflict: 'account_id,name', ignoreDuplicates: true },
  );
  if (error) throw new Error(`contract_models: ${error.message}`);
  return read();
}
