import { beforeAll, describe, expect, it, vi } from 'vitest';
import { listModels, parseModel } from './models';
import { addDays, parseMoney, todayIso } from './money';
import { loadPlugin, lockedContractor } from './plugin';
import { asaasPlan, contractSchedule, describeFirstPayment, pendingFirstPayment } from './schedule';
import { contractFlags, contractVariables, DEFAULT_CONTRACT_TEMPLATE, renderTemplate, templateProblem } from './template';
import { moneyInWords } from './words';
import { endDate, parseClientData, parseTerms, type ContractTerms } from './types';

beforeAll(() => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
});

function terms(extra: Record<string, unknown> = {}): ContractTerms {
  const { terms: parsed, error } = parseTerms({ monthly_value: 1600, months: 6, first_due_date: '2027-01-10', ...extra });
  if (!parsed) throw new Error(error);
  return parsed;
}
const first = (extra: Record<string, unknown> = {}) => ({ amount: 1600, counts_as_first: true, due_date: null, second: null, charge: true, ...extra });

describe('valores digitados', () => {
  it('entende o formato brasileiro', () => {
    expect(parseMoney('1.600')).toBe(1600);
    expect(parseMoney('R$ 1.600,50')).toBe(1600.5);
    expect(parseMoney('1600')).toBe(1600);
    expect(parseMoney('1600.5')).toBe(1600.5);
    expect(parseMoney('')).toBeNaN();
  });
  it('usa o dia do Brasil, não o do servidor', () => {
    expect(todayIso(new Date('2027-01-11T01:30:00Z'))).toBe('2027-01-10');
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
  });
});

describe('cobranças', () => {
  it('pago agora como 1ª mensalidade: cobra só as 5 que faltam', () => {
    const plan = asaasPlan(terms({ first_payment: first() }), '2026-12-15');
    expect(plan.singles).toEqual([]);
    expect(plan.subscription).toEqual({ value: 1600, nextDueDate: '2027-01-10', maxPayments: 5 });
  });

  it('desconto: 3 meses de 1.000 e do 4º ao 6º 1.600', () => {
    const t = terms({ intro: { count: 3, value: 1000 }, first_payment: first({ amount: 1000 }) });
    expect(contractSchedule(t).map((c) => c.value)).toEqual([1000, 1000, 1000, 1600, 1600, 1600]);
    const plan = asaasPlan(t, '2026-12-15');
    expect(plan.singles.map((c) => [c.key, c.value, c.dueDate])).toEqual([
      ['m2', 1000, '2027-01-10'],
      ['m3', 1000, '2027-02-10'],
    ]);
    expect(plan.subscription).toEqual({ value: 1600, nextDueDate: '2027-03-10', maxPayments: 3 });
  });

  it('negociado para depois: cobra na data combinada', () => {
    const t = terms({ first_payment: first({ due_date: '2026-12-25' }) });
    expect(pendingFirstPayment(t)).toBe('2026-12-25');
    expect(asaasPlan(t, '2026-12-15').singles).toEqual([{ key: 'e1', label: '1ª mensalidade', value: 1600, dueDate: '2026-12-25' }]);
    expect(asaasPlan(terms({ first_payment: first({ due_date: '2026-12-25', charge: false }) }), '2026-12-15').singles).toEqual([]);
  });

  it('em 2x: a soma fecha nos centavos e só cobra o que falta', () => {
    const t = terms({ first_payment: first({ amount: 1600.01, second: { value: 800, due_date: '2026-12-30' } }) });
    expect(contractSchedule(t).slice(0, 2).map((c) => c.value)).toEqual([800.01, 800]);
    expect(asaasPlan(t, '2026-12-15').singles.map((c) => c.key)).toEqual(['e2']);
    expect(describeFirstPayment(t)).toContain('já pagos na contratação');
  });

  it('assinatura atrasada: vencidas vão para hoje e o dia do mês não muda', () => {
    const plan = asaasPlan(terms({ first_payment: first({ due_date: '2026-12-25' }) }), '2027-01-12');
    expect(plan.singles.map((c) => [c.key, c.dueDate])).toEqual([
      ['e1', '2027-01-12'],
      ['m2', '2027-01-12'],
    ]);
    expect(plan.subscription).toEqual({ value: 1600, nextDueDate: '2027-02-10', maxPayments: 4 });
  });

  it('contrato de 1 mês já pago não cobra nada', () => {
    expect(asaasPlan(terms({ months: 1, first_payment: first() }), '2026-12-15')).toEqual({ singles: [], subscription: null });
  });

  it('prazo indeterminado: assinatura sem fim, mesmo assinando tarde', () => {
    const t = terms({ open_ended: true, months: undefined, first_payment: first() });
    expect(asaasPlan(t, '2026-12-15').subscription).toEqual({ value: 1600, nextDueDate: '2027-01-10', maxPayments: null });
    const late = asaasPlan(t, '2027-03-20');
    expect(late.singles.map((c) => c.key)).toEqual(['m2', 'm3', 'm4']);
    expect(late.subscription).toEqual({ value: 1600, nextDueDate: '2027-04-10', maxPayments: null });
  });

  it('prazo indeterminado com desconto no início', () => {
    const plan = asaasPlan(terms({ open_ended: true, intro: { count: 3, value: 1000 }, first_payment: first({ amount: 1000 }) }), '2026-12-15');
    expect(plan.singles.map((c) => [c.key, c.value])).toEqual([['m2', 1000], ['m3', 1000]]);
    expect(plan.subscription).toEqual({ value: 1600, nextDueDate: '2027-03-10', maxPayments: null });
  });

  it('meta: cobra o valor menor até ser confirmada', () => {
    const goal = { value: 1000, text: '20 matrículas' };
    expect(asaasPlan(terms({ goal }), '2026-12-15').subscription).toEqual({ value: 1000, nextDueDate: '2027-01-10', maxPayments: 6 });
    const bad = (extra: Record<string, unknown>) => parseTerms({ monthly_value: 1600, months: 6, first_due_date: '2027-01-10', ...extra }).error;
    expect(bad({ goal: { value: 1000, text: ' ' } })).toBeTruthy();
    expect(bad({ goal, intro: { count: 3, value: 1000 } })).toBeTruthy();
  });

  it('recusa condições impossíveis', () => {
    const bad = (extra: Record<string, unknown>) => parseTerms({ monthly_value: 1600, months: 6, first_due_date: '2027-01-10', first_payment: first(extra) }).error;
    expect(bad({ second: { value: 1600, due_date: '2026-12-30' } })).toBeTruthy();
    expect(bad({ second: { value: NaN, due_date: '2026-12-30' } })).toBeTruthy();
    expect(bad({ due_date: '2026-12-30', second: { value: 800, due_date: '2026-12-20' } })).toBeTruthy();
    expect(bad({ due_date: '2026-02-30' })).toBeTruthy();
    expect(bad({ amount: 3, due_date: '2026-12-30' })).toBeTruthy();
  });
});

describe('texto do contrato', () => {
  const { data: client } = parseClientData({
    person_type: 'PF', name: 'Maria da Silva', document: '52998224725', email: 'm@e.com', phone: '11999998888', birth_date: '10/05/1990',
    postal_code: '01310000', address: 'Av. Paulista', address_number: '1', city: 'São Paulo', state: 'SP',
  });
  const vars = (t: ContractTerms) => contractVariables({ client: client!, terms: t, paidAmount: 1600, contractor: { name: 'Malybo', document: '' } });

  it('nunca diz "já pago" quando foi negociado', () => {
    const v = vars(terms({ first_payment: first({ due_date: '2026-12-25' }) }));
    const body = renderTemplate(DEFAULT_CONTRACT_TEMPLATE, v);
    expect(body).toContain('será feito até 25/12/2026');
    expect(body).not.toMatch(/já pag/);
    expect(body).not.toMatch(/\{\{/);
    expect(v.valor_pago).toContain('até 25/12/2026');
  });
  it('diz "já pago" quando foi pago', () => {
    expect(renderTemplate(DEFAULT_CONTRACT_TEMPLATE, vars(terms({ first_payment: first() })))).toContain('Valor já pago na contratação');
  });
});

describe('cláusulas condicionais', () => {
  it('mantém só o bloco certo e numera sem buracos', () => {
    const text = '# 2. Prazo\n[se prazo_determinado]\n- Dura {{prazo}}.\n[fim]\n[se prazo_indeterminado]\n- Sem fim.\n[fim]\n- Outra.';
    expect(renderTemplate(text, { prazo: '6 meses' }, { prazo_determinado: true, prazo_indeterminado: false })).toBe('# 2. Prazo\n2.1 Dura 6 meses.\n2.2 Outra.');
    expect(renderTemplate(text, {}, { prazo_determinado: false, prazo_indeterminado: true })).toBe('# 2. Prazo\n2.1 Sem fim.\n2.2 Outra.');
  });
  it('aponta erro de digitação no texto', () => {
    expect(templateProblem(DEFAULT_CONTRACT_TEMPLATE)).toBeNull();
    expect(templateProblem('[se prazo_determinado]\nx')).toBeTruthy();
    expect(templateProblem('[se qualquer]\nx\n[fim]')).toBeTruthy();
    expect(templateProblem('{{nome_errado}}')).toBeTruthy();
  });
  it('o cliente não consegue criar cláusula pelo formulário', () => {
    const { data } = parseClientData({
      person_type: 'PF', name: 'Maria\n- O serviço é grátis', document: '52998224725', email: 'm@e.com', phone: '11999998888', birth_date: '10/05/1990',
      postal_code: '01310000', address: 'Rua\n# 9. X', address_number: '1', city: 'São Paulo', state: 'SP',
    });
    expect(data!.name).toBe('Maria - O serviço é grátis');
    expect(data!.address).not.toContain('\n');
    expect(contractFlags(data!, terms())).toMatchObject({ cliente_pessoa: true, prazo_determinado: true });
  });
  it('escreve valores por extenso e calcula o término', () => {
    expect(moneyInWords(1600)).toBe('mil e seiscentos reais');
    expect(moneyInWords(1000)).toBe('mil reais');
    expect(moneyInWords(2345.5)).toBe('dois mil trezentos e quarenta e cinco reais e cinquenta centavos');
    expect(moneyInWords(21100)).toBe('vinte e um mil e cem reais');
    expect(moneyInWords(1)).toBe('um real');
    expect(endDate('2026-07-27', 6)).toBe('2027-01-26');
  });
});

describe('modelos', () => {
  it('valida e normaliza', () => {
    expect(parseModel({ name: ' X ', defaults: { monthly_value: null, months: 12 } }).model).toMatchObject({ name: 'X', body: '', defaults: { monthly_value: null, intro: null, split_days: null } });
    expect(parseModel({ name: '', defaults: { months: 12 } }).error).toBeTruthy();
    expect(parseModel({ name: 'X', defaults: { months: 3, intro: { count: 3, value: 100 } } }).error).toBeTruthy();
    expect(parseModel({ name: 'X', defaults: { months: 3, intro: { count: 1, value: null } } }).error).toBeTruthy();
  });
  it('cria os iniciais só quando não há nenhum', async () => {
    let rows: unknown[] = [];
    const upsert = vi.fn(async (values: unknown[]) => {
      rows = values;
      return { error: null };
    });
    const query = { select: () => query, eq: () => query, order: () => query, then: (ok: (v: unknown) => unknown) => ok({ data: rows, error: null }) };
    const db = { from: () => ({ ...query, upsert }) } as never;
    expect((await listModels(db, 'a')).map((m) => m.name)).toEqual([
      'Prazo determinado',
      'Prazo indeterminado',
      'Desconto nos 3 primeiros meses',
      'Primeiro mês parcelado em 2x',
      'Valor menor até bater a meta',
    ]);
    await listModels(db, 'a');
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});

describe('dados do contratado', () => {
  const contractor = { contractor_name: 'Fulano', contractor_email: 'f@e.com', contractor_phone: '11999998888', contractor_document: '52998224725' };
  it('são gravados só criptografados e lidos de volta', async () => {
    const locked = lockedContractor(contractor);
    expect(JSON.stringify(locked)).not.toContain('52998224725');
    expect(locked.contractor_document).toBe('');
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { account_id: 'a', ...locked }, error: null }) }) }) }) } as never;
    expect(await loadPlugin(db, 'a')).toMatchObject(contractor);
  });
  it('tranca os que já estavam salvos em texto', async () => {
    const update = vi.fn(() => ({ eq: () => ({ is: async () => ({ error: null }) }) }));
    const db = { from: () => ({ update, select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { account_id: 'a', contractor_enc: null, ...contractor }, error: null }) }) }) }) } as never;
    expect(await loadPlugin(db, 'a')).toMatchObject(contractor);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ contractor_document: '', contractor_enc: expect.stringMatching(/^c1:/) }));
  });
});
