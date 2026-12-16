import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (value: string) => `plain:${value}` }));

import { recordLeadOrigin } from './lead-origins';
import {
  buildQualifiedLeadPayload,
  pickLeadIdentifier,
  sendQualifiedLead,
  type LeadOriginRow,
} from './qualified-lead';

const DEAL = 'deal-1';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const contact = { email: ' Lead@Example.com ', phone: '+55 (24) 99987-6543' };
const hashed = { em: [sha('lead@example.com')], ph: [sha('5524999876543')] };

const origin = (row: Partial<LeadOriginRow>): LeadOriginRow => ({
  deal_id: null,
  ctwa_clid: null,
  waba_id: null,
  fbc: null,
  fbp: null,
  client_ip: null,
  client_user_agent: null,
  page_url: null,
  leadgen_id: null,
  ...row,
});

const payloadOf = (rows: LeadOriginRow[], person: { email: string | null; phone: string | null } = contact) =>
  buildQualifiedLeadPayload({
    dealId: DEAL,
    eventTime: 1_700_000_000,
    identifier: pickLeadIdentifier(rows, DEAL),
    contact: person,
  });

describe('QualifiedLead payload by source', () => {
  it('WhatsApp ad: business messaging with the click only', () => {
    expect(payloadOf([origin({ ctwa_clid: 'clid', waba_id: 'waba' })])).toEqual({
      event_name: 'QualifiedLead',
      event_time: 1_700_000_000,
      event_id: 'deal_deal-1_qualifiedlead',
      action_source: 'business_messaging',
      messaging_channel: 'whatsapp',
      user_data: { whatsapp_business_account_id: 'waba', ctwa_clid: 'clid' },
    });
  });

  it('site form: website with click, cookie and hashed contact', () => {
    expect(
      payloadOf([origin({ fbc: 'fb.1.1.x', fbp: 'fb.1.2.y', client_user_agent: 'UA', page_url: 'https://crm/f' })]),
    ).toMatchObject({
      action_source: 'website',
      event_source_url: 'https://crm/f',
      user_data: { ...hashed, fbc: 'fb.1.1.x', fbp: 'fb.1.2.y', client_user_agent: 'UA' },
    });
  });

  it('instant form: the lead id', () => {
    expect(payloadOf([origin({ leadgen_id: '123' })])).toMatchObject({
      action_source: 'system_generated',
      user_data: { ...hashed, lead_id: '123' },
      custom_data: { event_source: 'crm' },
    });
  });

  it('manual lead: hashed contact only, and nothing without contact data', () => {
    expect(payloadOf([])).toMatchObject({ action_source: 'system_generated', user_data: hashed });
    expect(payloadOf([], { email: null, phone: null })).toBeNull();
  });

  it('prefers what came with the card, then the strongest identifier', () => {
    const ad = origin({ ctwa_clid: 'old', waba_id: 'waba' });
    const own = origin({ deal_id: DEAL, fbc: 'fb.1.1.x' });
    expect(pickLeadIdentifier([ad, own], DEAL).kind).toBe('website');
    expect(pickLeadIdentifier([origin({ leadgen_id: '1' }), ad], DEAL).kind).toBe('whatsapp');
  });
});

type Row = Record<string, unknown>;

/** Small in-memory stand-in for the tables the sender touches. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const table = (tables[name] ??= []);
    const filters: ((row: Row) => boolean)[] = [];
    let action: (() => Row[]) | null = null;
    const matches = () => table.filter((row) => filters.every((test) => test(row)));
    const run = () => ({ data: action ? action() : matches(), error: null });
    const query: Record<string, unknown> = {
      select: () => query,
      order: () => query,
      limit: () => query,
      eq: (key: string, value: unknown) => (filters.push((row) => row[key] === value), query),
      in: (key: string, list: unknown[]) => (filters.push((row) => list.includes(row[key])), query),
      insert: (row: Row) => {
        const created = { id: `${name}-${table.length + 1}`, ...row };
        table.push(created);
        action = () => [created];
        return query;
      },
      update: (patch: Row) => {
        action = () => matches().map((row) => ({ ...row, ...Object.assign(row, patch) }));
        return query;
      },
      delete: () => {
        action = () => {
          const gone = matches();
          tables[name] = table.filter((row) => !gone.includes(row));
          return gone;
        };
        return query;
      },
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      single: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => void) => resolve(run()),
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}

const base = (): Record<string, Row[]> => ({
  meta_mql_events: [
    { deal_id: DEAL, status: 'pending', account_id: 'acc', pipeline_id: 'p', stage_id: 's', entered_at: '2026-12-16T12:00:00Z' },
  ],
  deals: [{ id: DEAL, contact_id: 'c' }],
  contacts: [{ id: 'c', account_id: 'acc', ...contact }],
  lead_origins: [],
  whatsapp_config: [],
  meta_integrations: [
    { id: 'i1', account_id: 'acc', pipeline_id: 'p', is_active: true, source_type: 'meta_instant_form', dataset_id: 'ds-form', access_token_encrypted: 't1', api_version: 'v25.0' },
    { id: 'i2', account_id: 'acc', pipeline_id: 'p', is_active: true, source_type: 'elementor', dataset_id: 'ds-site', access_token_encrypted: 't2', api_version: 'v25.0' },
  ],
});

describe('sendQualifiedLead', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockImplementation(async () => new Response('{"events_received":1}'));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends once, to a single dataset, with the time the lead entered', async () => {
    const tables = base();
    const db = fakeDb(tables);
    expect(await sendQualifiedLead(db, DEAL)).toBe('sent');
    expect(await sendQualifiedLead(db, DEAL)).toBe('already');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/ds-site/events');
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body).data[0];
    expect(sent.event_time).toBe(Date.parse('2026-12-16T12:00:00Z') / 1000);
    expect(tables.meta_conversion_events).toMatchObject([{ status: 'sent', event_name: 'QualifiedLead' }]);
  });

  it('keeps a refusal as failed and does not send again by itself', async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":{"message":"no"}}', { status: 400 }));
    const tables = base();
    const db = fakeDb(tables);
    expect(await sendQualifiedLead(db, DEAL)).toBe('failed');
    expect(await sendQualifiedLead(db, DEAL)).toBe('already');
    expect(tables.meta_conversion_events).toMatchObject([{ status: 'failed' }]);
  });

  it('frees the lead when there is no dataset to send to', async () => {
    const tables: Record<string, Row[]> = { ...base(), meta_integrations: [] };
    expect(await sendQualifiedLead(fakeDb(tables), DEAL)).toBe('no_destination');
    expect(tables.meta_mql_events).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the environment dataset only for its own WhatsApp account', async () => {
    vi.stubEnv('META_CTWA_DATASET_ID', 'ds-wa');
    vi.stubEnv('META_CTWA_ACCESS_TOKEN', 'env-token');
    vi.stubEnv('META_CTWA_WABA_ID', 'waba');
    const lead = (waba: string) => ({
      ...base(),
      lead_origins: [{ ...origin({ ctwa_clid: 'clid', waba_id: waba }), contact_id: 'c', account_id: 'acc' }],
    });
    await sendQualifiedLead(fakeDb(lead('waba')), DEAL);
    await sendQualifiedLead(fakeDb(lead('other')), DEAL);
    expect(fetchMock.mock.calls[0][0]).toContain('/ds-wa/events');
    expect(fetchMock.mock.calls[1][0]).toContain('/ds-site/events');
  });
});

describe('recordLeadOrigin', () => {
  it('builds fbc from fbclid when the page did not', async () => {
    const tables: Record<string, Row[]> = {};
    await recordLeadOrigin(fakeDb(tables), { accountId: 'acc', contactId: 'c', source: 'site_form', fbclid: 'abc' });
    expect(tables.lead_origins[0].fbc).toMatch(/^fb\.1\.\d{13}\.abc$/);
  });

  it('tries again and never throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const insert = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ error: null });
    await recordLeadOrigin({ from: () => ({ insert }) } as unknown as SupabaseClient, {
      accountId: 'acc',
      contactId: 'c',
      source: 'whatsapp_ad',
      ctwaClid: 'clid',
    });
    expect(insert).toHaveBeenCalledTimes(2);
  });
});
