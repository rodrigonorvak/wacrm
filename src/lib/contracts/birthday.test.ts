import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBirthDate } from './types';

const mocks = vi.hoisted(() => ({ send: vi.fn(), push: vi.fn() }));
vi.mock('./notify', () => ({ sendApprovedTemplate: mocks.send, pushToOwner: mocks.push }));
vi.mock('./plugin', () => ({ loadPlugin: async () => ({}) }));
import { birthdayPrefixes, sendBirthdays } from './birthday';

const likes: string[] = [];
const claims = new Map<string, number>();
const db = {
  from: (table: string) => {
    const result =
      table === 'contract_plugins' ? [{ account_id: 'a1' }]
        : table === 'custom_fields' ? { id: 'f1' }
          : [{ contact: { id: 'c1', name: 'Maria da Silva', phone: '5511999998888' } }];
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: result, error: null }) };
    for (const name of ['select', 'eq', 'ilike', 'order', 'limit', 'maybeSingle']) q[name] = () => q;
    q.like = (_: string, value: string) => { likes.push(value); return q; };
    return q;
  },
  rpc: async (_: string, args: { p_key: string }) => {
    claims.set(args.p_key, (claims.get(args.p_key) ?? 0) + 1);
    return { data: claims.get(args.p_key), error: null };
  },
} as never;

beforeEach(() => {
  likes.length = 0;
  claims.clear();
  mocks.push.mockReset();
  mocks.send.mockReset().mockImplementation(async (_db, _acc, _phone, _name, message) =>
    (await message.claim()) ? { ok: true, detail: 'ok' } : null);
});

describe('aniversário', () => {
  it('envia uma vez por ano, com o primeiro nome, em horário comercial', async () => {
    const at10 = new Date('2027-05-10T13:00:00Z');
    expect(await sendBirthdays(db, new Date('2027-05-10T10:00:00Z'))).toBe(0);
    expect(await sendBirthdays(db, at10)).toBe(1);
    expect(await sendBirthdays(db, at10)).toBe(0);
    expect(likes[0]).toBe('10/05/%');
    expect(mocks.send.mock.calls[0][4]).toMatchObject({ template: 'malybo_aniversario_v2', body: ['Maria'] });
  });
  it('avisa o dono quando a mensagem falha', async () => {
    mocks.send.mockResolvedValue({ ok: false, detail: 'erro' });
    expect(await sendBirthdays(db, new Date('2027-05-10T13:00:00Z'))).toBe(0);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });
  it('trata 29 de fevereiro', () => {
    expect(birthdayPrefixes('2027-02-28')).toEqual(['28/02/', '29/02/']);
    expect(birthdayPrefixes('2028-02-28')).toEqual(['28/02/']);
  });
  it('valida a data digitada', () => {
    expect(parseBirthDate('10/05/1990', '2026-12-16')).toBe('1990-05-10');
    expect(parseBirthDate('31/02/1990', '2026-12-16')).toBeNull();
    expect(parseBirthDate('10/05/2020', '2026-12-16')).toBeNull();
    expect(parseBirthDate('1990-05-10', '2026-12-16')).toBeNull();
  });
});
