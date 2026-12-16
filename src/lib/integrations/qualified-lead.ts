import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';
import {
  ctwaDestinationFromEnv,
  hashEmail,
  hashPhone,
  postMetaEvent,
  type MetaDestination,
} from './meta-capi';

/**
 * QualifiedLead: sent once per lead, when the card enters the MQL column.
 * The database records the entry (meta_mql_events, migration 103); the row
 * is claimed here, so two callers can never send the same lead twice.
 */
export const QUALIFIED_LEAD = 'QualifiedLead';

export type LeadOriginRow = {
  deal_id: string | null;
  ctwa_clid: string | null;
  waba_id: string | null;
  fbc: string | null;
  fbp: string | null;
  client_ip: string | null;
  client_user_agent: string | null;
  page_url: string | null;
  leadgen_id: string | null;
};

export type LeadIdentifier =
  | { kind: 'whatsapp'; ctwaClid: string; wabaId: string }
  | {
      kind: 'website';
      fbc: string | null;
      fbp: string | null;
      clientIp: string | null;
      userAgent: string | null;
      pageUrl: string | null;
    }
  | { kind: 'instant_form'; leadgenId: string }
  | { kind: 'contact' };

/**
 * Best identifier of a lead: WhatsApp ad click, then site click/cookie, then
 * instant form. What arrived with this card wins over older visits of the
 * same person. `rows` come newest first.
 */
export function pickLeadIdentifier(
  rows: LeadOriginRow[],
  dealId: string,
  fallbackWabaId: string | null = null,
): LeadIdentifier {
  const own = rows.filter((row) => row.deal_id === dealId);
  for (const pool of [own, rows]) {
    const whatsapp = pool.find((row) => row.ctwa_clid && (row.waba_id || fallbackWabaId));
    if (whatsapp) {
      return {
        kind: 'whatsapp',
        ctwaClid: whatsapp.ctwa_clid as string,
        wabaId: (whatsapp.waba_id ?? fallbackWabaId) as string,
      };
    }
    const site = pool.find((row) => row.fbc) ?? pool.find((row) => row.fbp);
    if (site) {
      return {
        kind: 'website',
        fbc: site.fbc,
        fbp: site.fbp,
        clientIp: site.client_ip,
        userAgent: site.client_user_agent,
        pageUrl: site.page_url,
      };
    }
    const form = pool.find((row) => row.leadgen_id);
    if (form) return { kind: 'instant_form', leadgenId: form.leadgen_id as string };
  }
  return { kind: 'contact' };
}

export type QualifiedLeadPayload = {
  event_name: typeof QUALIFIED_LEAD;
  event_time: number;
  event_id: string;
  action_source: 'business_messaging' | 'website' | 'system_generated';
  messaging_channel?: 'whatsapp';
  event_source_url?: string;
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
};

/** Null when there is nothing Meta could match the lead with. */
export function buildQualifiedLeadPayload(input: {
  dealId: string;
  eventTime: number;
  identifier: LeadIdentifier;
  contact: { email: string | null; phone: string | null };
}): QualifiedLeadPayload | null {
  const { identifier } = input;
  const base = {
    event_name: QUALIFIED_LEAD,
    event_time: input.eventTime,
    event_id: `deal_${input.dealId}_qualifiedlead`,
  } as const;

  // Meta matches this one by the click alone; hashed contact data belongs
  // to a different payload.
  if (identifier.kind === 'whatsapp') {
    return {
      ...base,
      action_source: 'business_messaging',
      messaging_channel: 'whatsapp',
      user_data: {
        whatsapp_business_account_id: identifier.wabaId,
        ctwa_clid: identifier.ctwaClid,
      },
    };
  }

  const userData: Record<string, unknown> = {};
  const email = hashEmail(input.contact.email);
  const phone = hashPhone(input.contact.phone);
  if (email) userData.em = [email];
  if (phone) userData.ph = [phone];

  if (identifier.kind === 'website') {
    if (identifier.fbc) userData.fbc = identifier.fbc;
    if (identifier.fbp) userData.fbp = identifier.fbp;
    if (identifier.clientIp) userData.client_ip_address = identifier.clientIp;
    if (identifier.userAgent) userData.client_user_agent = identifier.userAgent;
    return {
      ...base,
      action_source: 'website',
      ...(identifier.pageUrl ? { event_source_url: identifier.pageUrl } : {}),
      user_data: userData,
    };
  }

  if (identifier.kind === 'instant_form') userData.lead_id = identifier.leadgenId;
  if (Object.keys(userData).length === 0) return null;
  return {
    ...base,
    action_source: 'system_generated',
    user_data: userData,
    custom_data: { event_source: 'crm', lead_event_source: 'Malybo CRM' },
  };
}

type Integration = {
  id: string;
  source_type: string;
  dataset_id: string;
  access_token_encrypted: string;
  api_version: string;
};

/** Only one integration receives the event: the one of the lead's source. */
function pickIntegration(integrations: Integration[], identifier: LeadIdentifier): Integration | null {
  const wanted = identifier.kind === 'instant_form' ? 'meta_instant_form' : 'elementor';
  return integrations.find((item) => item.source_type === wanted) ?? integrations[0] ?? null;
}

/** Leads from before lead_origins kept these values as contact fields. */
async function loadLegacyOrigin(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
): Promise<LeadOriginRow | null> {
  const names = ['meta_fbc', 'meta_fbp', 'meta_client_ip', 'meta_user_agent', 'meta_lead_id'];
  const { data: fields } = await db
    .from('custom_fields')
    .select('id, field_name')
    .eq('account_id', accountId)
    .in('field_name', names);
  if (!fields?.length) return null;
  const { data: values } = await db
    .from('contact_custom_values')
    .select('custom_field_id, value')
    .eq('contact_id', contactId)
    .in('custom_field_id', fields.map((field) => field.id));
  const valueOf = (name: string) => {
    const field = fields.find((item) => item.field_name === name);
    const value = values?.find((item) => item.custom_field_id === field?.id)?.value;
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  };
  return {
    deal_id: null,
    ctwa_clid: null,
    waba_id: null,
    fbc: valueOf('meta_fbc'),
    fbp: valueOf('meta_fbp'),
    client_ip: valueOf('meta_client_ip'),
    client_user_agent: valueOf('meta_user_agent'),
    page_url: null,
    leadgen_id: valueOf('meta_lead_id'),
  };
}

export type QualifiedLeadResult = 'sent' | 'failed' | 'already' | 'no_destination' | 'no_data';

export async function sendQualifiedLead(db: SupabaseClient, dealId: string): Promise<QualifiedLeadResult> {
  const { data: entry, error: claimError } = await db
    .from('meta_mql_events')
    .update({ status: 'sending' })
    .eq('deal_id', dealId)
    .eq('status', 'pending')
    .select('account_id, pipeline_id, stage_id, entered_at')
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!entry) return 'already';

  // Nothing went out: forget the entry, so the lead can still send it when
  // it enters the column again.
  const release = async (result: QualifiedLeadResult) => {
    await db.from('meta_mql_events').delete().eq('deal_id', dealId);
    return result;
  };

  let saved = false;
  try {
    const accountId = entry.account_id as string;
    const { data: deal, error: dealError } = await db
      .from('deals')
      .select('contact_id')
      .eq('id', dealId)
      .maybeSingle();
    if (dealError) throw new Error(dealError.message);
    const contactId = deal?.contact_id as string | null | undefined;
    if (!contactId) return await release('no_data');

    const [contactResult, originsResult, integrationsResult, whatsappResult] = await Promise.all([
      db.from('contacts').select('phone, email').eq('id', contactId).eq('account_id', accountId).maybeSingle(),
      db
        .from('lead_origins')
        .select('deal_id, ctwa_clid, waba_id, fbc, fbp, client_ip, client_user_agent, page_url, leadgen_id')
        .eq('contact_id', contactId)
        .eq('account_id', accountId)
        .order('captured_at', { ascending: false }),
      db
        .from('meta_integrations')
        .select('id, source_type, dataset_id, access_token_encrypted, api_version')
        .eq('account_id', accountId)
        .eq('pipeline_id', entry.pipeline_id)
        .eq('is_active', true),
      db.from('whatsapp_config').select('waba_id').eq('account_id', accountId).limit(1).maybeSingle(),
    ]);
    const readError = contactResult.error ?? originsResult.error ?? integrationsResult.error;
    if (readError) throw new Error(readError.message);
    const contact = contactResult.data as { phone: string | null; email: string | null } | null;
    if (!contact) return await release('no_data');

    let rows = (originsResult.data ?? []) as LeadOriginRow[];
    if (!rows.length) {
      const legacy = await loadLegacyOrigin(db, accountId, contactId);
      if (legacy) rows = [legacy];
    }
    const identifier = pickLeadIdentifier(
      rows,
      dealId,
      (whatsappResult.data?.waba_id as string | null | undefined) ?? null,
    );
    const payload = buildQualifiedLeadPayload({
      dealId,
      eventTime: Math.floor(new Date(entry.entered_at as string).getTime() / 1000),
      identifier,
      contact,
    });
    if (!payload) return await release('no_data');

    const fromEnv = identifier.kind === 'whatsapp' ? ctwaDestinationFromEnv(identifier.wabaId) : null;
    const integration = fromEnv
      ? null
      : pickIntegration((integrationsResult.data ?? []) as Integration[], identifier);
    if (!fromEnv && !integration) return await release('no_destination');

    const { data: event, error: insertError } = await db
      .from('meta_conversion_events')
      .insert({
        integration_id: integration?.id ?? null,
        account_id: accountId,
        pipeline_id: entry.pipeline_id,
        deal_id: dealId,
        contact_id: contactId,
        stage_id: entry.stage_id,
        event_name: QUALIFIED_LEAD,
        event_id: payload.event_id,
        payload,
        status: 'pending',
        attempts: 1,
      })
      .select('id')
      .single();
    if (insertError || !event) throw new Error(insertError?.message ?? 'Evento não registrado');
    saved = true;

    // From here on the lead counts as used: a refusal by Meta is kept as
    // "failed" and goes again only through the retry button.
    let result: QualifiedLeadResult;
    try {
      const destination: MetaDestination = fromEnv ?? {
        datasetId: integration!.dataset_id,
        accessToken: decrypt(integration!.access_token_encrypted),
        apiVersion: integration!.api_version,
      };
      const response = await postMetaEvent(destination, payload);
      const now = new Date().toISOString();
      await db
        .from('meta_conversion_events')
        .update({ status: 'sent', meta_response: response, sent_at: now })
        .eq('id', event.id);
      if (integration) {
        await db.from('meta_integrations').update({ last_event_at: now, last_error: null }).eq('id', integration.id);
      }
      result = 'sent';
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao enviar o evento para a Meta';
      console.error('[meta] QualifiedLead failed:', message);
      await db
        .from('meta_conversion_events')
        .update({ status: 'failed', error_message: message })
        .eq('id', event.id);
      if (integration) {
        await db.from('meta_integrations').update({ last_error: message }).eq('id', integration.id);
      }
      result = 'failed';
    }
    await db
      .from('meta_mql_events')
      .update({ status: 'done', processed_at: new Date().toISOString() })
      .eq('deal_id', dealId);
    return result;
  } catch (error) {
    // Nothing was sent yet: the every-minute run picks it up again.
    if (!saved) await db.from('meta_mql_events').update({ status: 'pending' }).eq('deal_id', dealId);
    throw error;
  }
}

/** A form set to not send stage events: drops the entry it just created. */
export async function skipQualifiedLead(db: SupabaseClient, dealId: string): Promise<void> {
  await db.from('meta_mql_events').delete().eq('deal_id', dealId).eq('status', 'pending');
}

/**
 * Every minute: leads that entered the column by a path that does not send
 * at once (automation, import, label). The wait leaves the direct senders
 * time to go first.
 */
export async function runPendingQualifiedLeads(db: SupabaseClient, limit = 25): Promise<{ sent: number }> {
  const { data, error } = await db
    .from('meta_mql_events')
    .select('deal_id')
    .eq('status', 'pending')
    .lte('entered_at', new Date(Date.now() - 60_000).toISOString())
    .order('entered_at')
    .limit(limit);
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const row of data ?? []) {
    const result = await sendQualifiedLead(db, row.deal_id as string).catch((err) => {
      console.error('[meta] QualifiedLead not processed:', err);
      return null;
    });
    if (result === 'sent') sent++;
  }
  return { sent };
}
