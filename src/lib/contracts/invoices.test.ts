import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  push: vi.fn(),
  list: vi.fn(),
  customer: vi.fn(),
  plugin: { account_id: 'a1', asaas_env: 'production', invoice_whatsapp_since: '2026-12-10' } as Record<string, unknown>,
}));
vi.mock('./notify', async (original) => ({
  ...(await original<typeof import('./notify')>()),
  sendApprovedTemplate: mocks.send,
  pushToOwner: mocks.push,
}));
vi.mock('./plugin', () => ({ loadPlugin: async () => mocks.plugin, asaasKey: () => 'key' }));
vi.mock('./asaas', () => ({ listAuthorizedInvoices: mocks.list, getCustomer: mocks.customer }));
vi.mock('@/lib/webhooks/ssrf', () => ({ isDeliverableUrl: async (url: string) => !url.includes('interno') }));
import { sendInvoices, shouldSend } from './invoices';

type Row = Record<string, unknown>;
let sends: Row[] = [];
let contact: Row | null = null;
let approved = true;

/** Just enough of Supabase for this flow; contract_invoice_sends really stores. */
const db = {
  from: (table: string) => {
    const filters: [string, unknown][] = [];
    let change: Row | null = null;
    const run = () => {
      if (table === 'contract_plugins') return { data: [{ account_id: 'a1' }], error: null };
      if (table === 'message_templates') return { data: approved ? { id: 't' } : null, error: null };
      if (table === 'contracts') return { data: contact ? { contact } : null, error: null };
      const found = sends.filter((row) => filters.every(([key, value]) => row[key] === value));
      if (change) found.forEach((row) => Object.assign(row, change));
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    const query: Record<string, unknown> = {
      then: (ok: (value: unknown) => void) => ok(run()),
      maybeSingle: async () => run(),
      eq: (key: string, value: unknown) => (filters.push([key, value]), query),
      update: (value: Row) => ((change = value), query),
      insert: async (row: Row) => {
        if (sends.some((item) => item.invoice_id === row.invoice_id)) return { error: { code: '23505', message: 'dup' } };
        sends.push({ status: 'sending', attempts: 1, updated_at: new Date().toISOString(), ...row });
        return { error: null };
      },
    };
    for (const name of ['select', 'not', 'order', 'limit', 'gte']) query[name] = () => query;
    return query;
  },
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'https://arquivo/nota' }, error: null }),
    }),
  },
} as never;

const invoice = { id: 'inv_1', status: 'AUTHORIZED', customer: 'cus_1', number: '42', value: 1500, effectiveDate: '2026-12-15', pdfUrl: 'https://nota/1.pdf' };
const noon = new Date('2026-12-17T15:00:00Z');

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  sends = [];
  approved = true;
  contact = { id: 'c1', name: 'Maria da Silva', phone: '11999998888' };
  mocks.plugin.asaas_env = 'production';
  mocks.list.mockResolvedValue([invoice]);
  mocks.send.mockResolvedValue({ ok: true, detail: 'ok' });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('%PDF-1.4 nota')));
});

describe('nota fiscal pelo WhatsApp', () => {
  it('envia o PDF uma única vez', async () => {
    expect(await sendInvoices(db, noon)).toBe(1);
    expect(await sendInvoices(db, noon)).toBe(0);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][2]).toBe('11999998888');
    expect(mocks.send.mock.calls[0][4]).toMatchObject({
      template: 'malybo_nota_fiscal',
      body: ['Maria', '1.500,00'],
      document: {
        filename: 'Nota fiscal 42.pdf',
        savedUrl: '/api/whatsapp/inbound-media/account-a1/inbound/nota-fiscal-inv_1.pdf',
      },
    });
    expect(sends[0]).toMatchObject({ status: 'sent', contact_id: 'c1', customer_name: 'Maria da Silva' });
  });

  it('sem contato no CRM usa o celular do Asaas', async () => {
    contact = null;
    mocks.customer.mockResolvedValue({ name: 'João', mobilePhone: '11977776666' });
    await sendInvoices(db, noon);
    expect(mocks.send.mock.calls[0][2]).toBe('11977776666');
  });

  it('não envia em modo teste, de madrugada nem sem modelo aprovado', async () => {
    mocks.plugin.asaas_env = 'sandbox';
    expect(await sendInvoices(db, noon)).toBe(0);
    mocks.plugin.asaas_env = 'production';
    expect(await sendInvoices(db, new Date('2026-12-17T05:00:00Z'))).toBe(0);
    approved = false;
    expect(await sendInvoices(db, noon)).toBe(0);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(sends).toHaveLength(0);
  });

  it('recusa arquivo que não é PDF e endereço interno', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>')));
    await sendInvoices(db, noon);
    expect(sends[0]).toMatchObject({ status: 'failed', detail: 'o endereço da nota não abriu um PDF' });
    sends = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://interno/x' } })));
    await sendInvoices(db, noon);
    expect(sends[0]).toMatchObject({ status: 'failed', detail: 'endereço da nota inválido' });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('avisa o dono só na última tentativa', async () => {
    mocks.send.mockResolvedValue({ ok: false, detail: 'Erro da Meta' });
    for (let hour = 0; hour < 5; hour++) {
      await sendInvoices(db, new Date(noon.getTime() + hour * 60_000));
      sends[0].updated_at = '2026-12-17T10:00:00Z';
    }
    expect(mocks.send).toHaveBeenCalledTimes(3);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('entregue pela Meta e não salva no CRM não é repetida', async () => {
    mocks.send.mockResolvedValue({ ok: false, detail: 'Mensagem enviada pela Meta, mas não salva no CRM: x' });
    await sendInvoices(db, noon);
    expect(sends[0].status).toBe('sent');
  });

  it('nunca repete um envio interrompido no meio', () => {
    const old = { attempts: 1, updated_at: '2026-01-01T00:00:00Z' };
    expect(shouldSend({ ...old, status: 'sending' }, Date.now())).toBe(false);
    expect(shouldSend({ ...old, status: 'failed' }, Date.now())).toBe(true);
    expect(shouldSend({ ...old, status: 'failed', attempts: 3 }, Date.now())).toBe(false);
  });
});
