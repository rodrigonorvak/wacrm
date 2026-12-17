import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), push: vi.fn() }));
vi.mock('./notify', () => ({ sendApprovedTemplate: mocks.send, pushToOwner: mocks.push }));
vi.mock('./plugin', () => ({ loadPlugin: async () => ({}) }));
import { contractLights, isClosedStage, isContractActive, type ContractPeriod } from './active';
import { easterDate, seasonOf, sendSeasonalGreetings } from './seasonal';

const signed = { client_signed_at: '2026-06-27T12:00:00Z', contractor_signed_at: '2026-06-27T13:00:00Z' };
const contract = (over: Partial<ContractPeriod> = {}): ContractPeriod => ({
  status: 'completed', terms: { months: 6, start_date: '2026-07-27' }, ...signed, ...over,
});
const closed = { stage: { name: 'Contrato fechado', stage_type: 'purchase', contract_automation: false } };

describe('contrato ativo', () => {
  it('vale até o último dia e apaga no seguinte', () => {
    expect(isContractActive(contract(), '2027-01-26')).toBe(true);
    expect(isContractActive(contract(), '2027-01-27')).toBe(false);
  });
  it('não acende cancelado nem sem as duas assinaturas; sem prazo fica aceso', () => {
    expect(isContractActive(contract({ status: 'canceled' }), '2026-08-01')).toBe(false);
    expect(isContractActive(contract({ contractor_signed_at: null }), '2026-08-01')).toBe(false);
    expect(isContractActive(contract({ terms: { months: 1, open_ended: true } }), '2040-01-01')).toBe(true);
  });
  it('a renovação reacende a luz, em qualquer ordem', () => {
    const old = { ...contract(), deal_id: 'd' };
    const renewal = { ...contract({ terms: { months: 6, start_date: '2027-01-27' } }), deal_id: 'd' };
    for (const list of [[old, renewal], [renewal, old]]) {
      expect(contractLights(list, '2027-03-01').get('d')).toEqual({ active: true, label: 'Contrato ativo até 26/07/2027' });
    }
    expect(contractLights([old], '2027-03-01').get('d')).toEqual({ active: false, label: 'Contrato vencido em 26/01/2027' });
  });
  it('reconhece a coluna de contrato fechado', () => {
    expect(isClosedStage({ name: 'Contrato fechado', contract_automation: true })).toBe(true);
    expect(isClosedStage({ name: 'Reunião', stage_type: 'schedule' })).toBe(false);
  });
});

let rows: unknown[] = [];
const claims = new Map<string, number>();
const db = {
  from: (table: string) => {
    const result = table === 'contract_plugins' ? [{ account_id: 'a1' }] : rows;
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: result, error: null }) };
    for (const name of ['select', 'eq', 'neq', 'not', 'order', 'limit']) q[name] = () => q;
    return q;
  },
  rpc: async (_: string, args: { p_key: string }) => {
    claims.set(args.p_key, (claims.get(args.p_key) ?? 0) + 1);
    return { data: claims.get(args.p_key), error: null };
  },
} as never;
const person = (id: string) => ({ id, name: 'Maria da Silva', phone: '5511999998888' });

describe('mensagens sazonais', () => {
  beforeEach(() => {
    claims.clear();
    mocks.push.mockReset();
    mocks.send.mockReset().mockImplementation(async (_db, _acc, _phone, _name, message) =>
      (await message.claim()) ? { ok: true, detail: 'ok' } : null);
  });
  it('acerta as datas', () => {
    expect([2026, 2027, 2028, 2038].map(easterDate)).toEqual(['2026-04-05', '2027-03-28', '2028-04-16', '2038-04-25']);
    expect(seasonOf('2026-12-25')?.template).toBe('malybo_natal');
    expect(seasonOf('2027-01-01')?.template).toBe('malybo_ano_novo');
    expect(seasonOf('2027-03-28')?.template).toBe('malybo_pascoa');
    expect(seasonOf('2026-12-24')).toBeNull();
  });
  it('envia uma vez, só para ativos na coluna de contrato fechado', async () => {
    rows = [
      { ...contract(), contact: person('ativo'), deal: closed },
      { ...contract(), contact: person('ativo'), deal: closed },
      { ...contract({ terms: { months: 3, start_date: '2026-07-27' } }), contact: person('vencido'), deal: closed },
      { ...contract(), contact: person('saiu'), deal: { stage: { name: 'Sem interesse', stage_type: 'disqualified' } } },
      { ...contract(), contact: person('sem-card'), deal: null },
    ];
    expect(await sendSeasonalGreetings(db, new Date('2026-12-25T10:00:00Z'))).toBe(0);
    expect(await sendSeasonalGreetings(db, new Date('2026-12-25T13:00:00Z'))).toBe(1);
    expect(await sendSeasonalGreetings(db, new Date('2026-12-25T13:10:00Z'))).toBe(0);
    expect([...claims.keys()]).toEqual(['seasonal:natal:ativo:2026']);
    expect(mocks.send.mock.calls[0][4]).toMatchObject({ template: 'malybo_natal', body: ['Maria'] });
  });
  it('junta as falhas em um aviso só', async () => {
    mocks.send.mockResolvedValue({ ok: false, detail: 'erro' });
    rows = ['a', 'b'].map((id) => ({ ...contract(), contact: person(id), deal: closed }));
    expect(await sendSeasonalGreetings(db, new Date('2026-12-25T13:00:00Z'))).toBe(0);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });
});
