import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptJson, encryptText } from './crypto';
import { SENT_TO_SIGN_STEP } from './messages';

const mocks = vi.hoisted(() => ({ send: vi.fn(), status: vi.fn() }));
vi.mock('./notify', () => ({ sendContractWhatsApp: mocks.send, sendContractEmail: vi.fn(), pushToOwner: vi.fn(), emailHtml: vi.fn() }));
vi.mock('./autentique', () => ({ documentStatus: mocks.status, createDocument: vi.fn(), signatureLink: vi.fn() }));
vi.mock('./plugin', async (original) => ({
  ...(await original<typeof import('./plugin')>()),
  loadPlugin: async () => ({ contractor_email: 'malybo@exemplo.com' }),
  autentiqueKey: () => 'chave',
}));

const now = new Date('2026-12-16T20:30:00Z').getTime();
type Row = Record<string, unknown> & { events: { step: string; ok: boolean; at: string }[] };
let row: Row;

/** One-row table: filters apply to updates the way PostgREST does. */
function fakeDb() {
  return {
    from: () => {
      let patch: Record<string, unknown> | null = null;
      let match = true;
      const run = () => {
        if (!match) return null;
        if (patch) row = { ...row, ...patch, updated_at: `${row.updated_at}+` } as Row;
        patch = null;
        return row;
      };
      const q = {
        select: () => q,
        order: () => q,
        update: (value: Record<string, unknown>) => { patch = value; return q; },
        eq: (key: string, value: unknown) => { if (row[key] !== value) match = false; return q; },
        is: (key: string, value: unknown) => { if ((row[key] ?? null) !== value) match = false; return q; },
        limit: async () => ({ data: match ? [row] : [], error: null }),
        maybeSingle: async () => ({ data: run(), error: null }),
        single: async () => ({ data: run(), error: null }),
      };
      return q;
    },
  } as never;
}

beforeEach(() => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  mocks.send.mockReset().mockResolvedValue({ ok: true, detail: 'ok' });
  mocks.status.mockReset().mockResolvedValue({ signatures: [] });
  row = {
    id: 'c1', account_id: 'a1', status: 'awaiting_signatures', updated_at: 'v1',
    autentique_document_id: 'd1', client_sign_link: 'https://assina.ae/x', client_signed_at: null, contractor_signed_at: null,
    form_token_enc: encryptText('token-do-cliente-1234'),
    client_data_enc: encryptJson({ name: 'Maria da Silva', email: 'maria@exemplo.com', phone: '11999998888' }),
    events: [{ at: new Date(now - 8.5 * 3_600_000).toISOString(), step: SENT_TO_SIGN_STEP, ok: true }],
  };
});

describe('lembrete do contrato sem assinatura', () => {
  it('envia uma vez, com o nome e o link do cliente', async () => {
    const { remindUnsignedContracts } = await import('./engine');
    expect(await remindUnsignedContracts(fakeDb(), now)).toBe(1);
    expect(await remindUnsignedContracts(fakeDb(), now)).toBe(0);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][4]).toMatchObject({
      template: 'malybo_contrato_lembrete_v2',
      personName: 'Maria',
      link: expect.stringMatching(/\/contrato\/assinar\/token-do-cliente-1234$/),
    });
  });

  it('não envia para quem acabou de assinar', async () => {
    mocks.status.mockResolvedValue({ signatures: [{ email: 'maria@exemplo.com', signed: '2026-12-16T20:00:00Z' }] });
    const { remindUnsignedContracts } = await import('./engine');
    expect(await remindUnsignedContracts(fakeDb(), now)).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
