import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptJson, encryptText } from './crypto';
import { SENT_TO_SIGN_STEP, WHATSAPP_STEPS } from './messages';

const mocks = vi.hoisted(() => ({ send: vi.fn(), status: vi.fn() }));
vi.mock('./notify', () => ({ sendContractWhatsApp: mocks.send, sendContractEmail: vi.fn(), pushToOwner: vi.fn(), emailHtml: vi.fn() }));
vi.mock('./autentique', () => ({ documentStatus: mocks.status, createDocument: vi.fn(), signatureLink: vi.fn() }));
vi.mock('./plugin', async (original) => ({
  ...(await original<typeof import('./plugin')>()),
  loadPlugin: async () => ({ contractor_email: 'malybo@exemplo.com', contractor_name: 'Malybo', contractor_phone: '24911112222' }),
  autentiqueKey: () => 'chave',
}));

const now = new Date('2026-12-16T20:30:00Z').getTime();
type Row = Record<string, unknown> & { events: { step: string; ok: boolean; at: string }[] };
let row: Row;

const claims = new Map<string, number>();

/** One-row table: filters apply to updates the way PostgREST does. */
function fakeDb() {
  return {
    rpc: async (_: string, args: { p_key: string }) => {
      claims.set(args.p_key, (claims.get(args.p_key) ?? 0) + 1);
      return { data: claims.get(args.p_key), error: null };
    },
    from: (table: string) => {
      if (table === 'contacts') {
        const contact = { select: () => contact, eq: () => contact, maybeSingle: async () => ({ data: { name: 'Maria', phone: '+5521911110000' } }) };
        return contact;
      }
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
        gte: () => q,
        in: (key: string, values: unknown[]) => { if (!values.includes(row[key])) match = false; return q; },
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
  claims.clear();
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  mocks.send.mockReset().mockResolvedValue({ ok: true, detail: 'ok' });
  mocks.status.mockReset().mockResolvedValue({ signatures: [] });
  row = {
    id: 'c1', account_id: 'a1', status: 'awaiting_signatures', updated_at: 'v1',
    autentique_document_id: 'd1', client_sign_link: 'https://assina.ae/x', contractor_sign_link: 'https://assina.ae/y', client_signed_at: null, contractor_signed_at: null,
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

describe('reenvio do que a Meta recusou', () => {
  const failed = (step: string) => ({ at: new Date(now - 600_000).toISOString(), step, ok: false, detail: 'WhatsApp não enviado: Erro da Meta: (#131037)' });

  it('manda ao cliente e ao contratado, uma vez cada', async () => {
    row.events.push(failed(WHATSAPP_STEPS.sign), failed(WHATSAPP_STEPS.contractorSign));
    const { retryFailedWhatsApp } = await import('./engine');
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(2);
    claims.clear();
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(0);
    expect(mocks.send.mock.calls.map((call) => [call[2], call[4].personName])).toEqual([
      ['11999998888', 'Maria'],
      ['24911112222', 'Maria da Silva'],
    ]);
  });

  it('continua tentando enquanto falha, uma vez por hora e sem encher o histórico', async () => {
    mocks.send.mockResolvedValue({ ok: false, detail: 'WhatsApp não enviado: erro' });
    row.events.push(failed(WHATSAPP_STEPS.sign));
    const { retryFailedWhatsApp } = await import('./engine');
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(0);
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(0);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(row.events).toHaveLength(2);
    claims.clear();
    await retryFailedWhatsApp(fakeDb(), now);
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it('usa o WhatsApp em que o lead conversa, não o digitado no formulário', async () => {
    Object.assign(row, { contact_id: 'ct1' });
    row.events.push(failed(WHATSAPP_STEPS.sign));
    const { retryFailedWhatsApp } = await import('./engine');
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(1);
    expect(mocks.send.mock.calls[0][2]).toBe('+5521911110000');
  });

  it('não manda a quem já assinou', async () => {
    row.client_signed_at = '2026-12-16T20:00:00Z';
    row.events.push(failed(WHATSAPP_STEPS.sign));
    const { retryFailedWhatsApp } = await import('./engine');
    expect(await retryFailedWhatsApp(fakeDb(), now)).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
