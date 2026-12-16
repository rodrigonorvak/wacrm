import { decrypt } from '@/lib/whatsapp/encryption';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getMetaEventForStageType } from '@/lib/pipelines/stage-type';
import type { MetaIntegrationSource } from '@/types';
import { ctwaDestinationFromEnv, hashEmail, hashPhone, postMetaEvent } from './meta-capi';
import { QUALIFIED_LEAD, sendQualifiedLead } from './qualified-lead';

type MetaIntegrationRow = {
  id: string;
  account_id: string;
  pipeline_id: string;
  source_type: MetaIntegrationSource;
  dataset_id: string;
  access_token_encrypted: string;
  api_version: string;
};

type ContactRow = {
  phone: string | null;
  email: string | null;
};

export type MetaEventName = 'Lead' | 'QualifiedLead' | 'Schedule' | 'Purchase' | 'LeadDisqualified';

export interface MetaEventInput {
  accountId: string;
  pipelineId: string;
  dealId: string;
  contactId: string;
  stageId: string;
  eventName: MetaEventName;
  value?: number;
  currency?: string;
}

export type MetaStageEventInput = Omit<MetaEventInput, 'eventName'>;

export interface MetaEventPayload {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: 'website' | 'system_generated';
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
}

/** Browser signals captured by the site form; they raise Meta's match quality. */
export interface MetaBrowserSignals {
  fbc?: string | null;
  fbp?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
}

export const META_SIGNAL_FIELDS = {
  fbc: 'meta_fbc',
  fbp: 'meta_fbp',
  clientIp: 'meta_client_ip',
  userAgent: 'meta_user_agent',
} as const;

export function buildMetaEventPayload(
  integration: Pick<MetaIntegrationRow, 'source_type'>,
  input: Pick<MetaEventInput, 'dealId' | 'eventName' | 'value' | 'currency'>,
  contact: ContactRow,
  leadId?: string | null,
  eventTime = Math.floor(Date.now() / 1000),
  signals: MetaBrowserSignals = {},
): MetaEventPayload {
  const userData: Record<string, unknown> = {};
  if (signals.fbc) userData.fbc = signals.fbc;
  if (signals.fbp) userData.fbp = signals.fbp;
  if (signals.clientIp) userData.client_ip_address = signals.clientIp;
  if (signals.userAgent) userData.client_user_agent = signals.userAgent;
  const email = hashEmail(contact.email);
  const phone = hashPhone(contact.phone);
  if (email) userData.em = [email];
  if (phone) userData.ph = [phone];
  if (integration.source_type === 'meta_instant_form' && leadId) {
    userData.lead_id = leadId;
  }

  const payload: MetaEventPayload = {
    event_name: input.eventName,
    event_time: eventTime,
    event_id: `deal_${input.dealId}_${input.eventName.toLowerCase()}`,
    action_source: integration.source_type === 'elementor' ? 'website' : 'system_generated',
    user_data: userData,
  };

  if (integration.source_type === 'meta_instant_form') {
    payload.custom_data = {
      lead_event_source: 'WACRM',
      event_source: 'crm',
    };
  }

  if (input.eventName === 'Purchase') {
    payload.custom_data = {
      ...(payload.custom_data ?? {}),
      value: input.value ?? 0,
      currency: input.currency ?? 'BRL',
    };
  }

  return payload;
}

async function loadLeadId(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  contactId: string,
): Promise<string | null> {
  const { data: field } = await db
    .from('custom_fields')
    .select('id')
    .eq('account_id', accountId)
    .eq('field_name', 'meta_lead_id')
    .maybeSingle();
  if (!field?.id) return null;

  const { data: value } = await db
    .from('contact_custom_values')
    .select('value')
    .eq('contact_id', contactId)
    .eq('custom_field_id', field.id)
    .maybeSingle();
  return typeof value?.value === 'string' ? value.value : null;
}

async function loadBrowserSignals(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  contactId: string,
): Promise<MetaBrowserSignals> {
  const names = Object.values(META_SIGNAL_FIELDS);
  const { data: fields } = await db
    .from('custom_fields')
    .select('id, field_name')
    .eq('account_id', accountId)
    .in('field_name', names);
  if (!fields?.length) return {};
  const { data: values } = await db
    .from('contact_custom_values')
    .select('custom_field_id, value')
    .eq('contact_id', contactId)
    .in('custom_field_id', fields.map((field) => field.id));
  const byName = new Map<string, string>();
  for (const row of values ?? []) {
    const field = fields.find((item) => item.id === row.custom_field_id);
    if (field && typeof row.value === 'string' && row.value.trim()) {
      byName.set(field.field_name as string, row.value.trim());
    }
  }
  return {
    fbc: byName.get(META_SIGNAL_FIELDS.fbc) ?? null,
    fbp: byName.get(META_SIGNAL_FIELDS.fbp) ?? null,
    clientIp: byName.get(META_SIGNAL_FIELDS.clientIp) ?? null,
    userAgent: byName.get(META_SIGNAL_FIELDS.userAgent) ?? null,
  };
}

export async function sendMetaEvent(
  input: MetaEventInput,
  integrationId?: string,
): Promise<void> {
  const db = supabaseAdmin();
  let integrationsQuery = db
    .from('meta_integrations')
    .select('id, account_id, pipeline_id, source_type, dataset_id, access_token_encrypted, api_version')
    .eq('account_id', input.accountId)
    .eq('pipeline_id', input.pipelineId)
    .eq('is_active', true);
  if (integrationId) integrationsQuery = integrationsQuery.eq('id', integrationId);

  const [{ data: integrations }, { data: contact }, leadId, signals] = await Promise.all([
    integrationsQuery,
    db
      .from('contacts')
      .select('phone, email')
      .eq('id', input.contactId)
      .eq('account_id', input.accountId)
      .maybeSingle(),
    loadLeadId(db, input.accountId, input.contactId),
    loadBrowserSignals(db, input.accountId, input.contactId),
  ]);

  if (!integrations?.length || !contact) return;

  for (const integration of integrations as MetaIntegrationRow[]) {
    const payload = buildMetaEventPayload(
      integration,
      input,
      contact,
      leadId,
      undefined,
      signals,
    );
    const eventId = payload.event_id;

    if (integration.source_type === 'meta_instant_form' && !payload.user_data.lead_id) {
      await db.from('meta_conversion_events').upsert(
        {
          integration_id: integration.id,
          account_id: input.accountId,
          pipeline_id: input.pipelineId,
          deal_id: input.dealId,
          contact_id: input.contactId,
          stage_id: input.stageId,
          event_name: input.eventName,
          event_id: eventId,
          payload,
          status: 'failed',
          error_message: 'Falta o ID do lead da Meta para eventos de Formulários Instantâneos',
          attempts: 0,
        },
        { onConflict: 'integration_id,event_id', ignoreDuplicates: true },
      );
      continue;
    }

    const { error: insertError } = await db.from('meta_conversion_events').insert({
      integration_id: integration.id,
      account_id: input.accountId,
      pipeline_id: input.pipelineId,
      deal_id: input.dealId,
      contact_id: input.contactId,
      stage_id: input.stageId,
      event_name: input.eventName,
      event_id: eventId,
      payload,
      status: 'pending',
      attempts: 1,
    });
    if (insertError?.code === '23505') continue;
    if (insertError) continue;

    try {
      const responseBody = await postMetaEvent(
        {
          datasetId: integration.dataset_id,
          accessToken: decrypt(integration.access_token_encrypted),
          apiVersion: integration.api_version,
        },
        payload,
      );

      await db
        .from('meta_conversion_events')
        .update({ status: 'sent', meta_response: responseBody, sent_at: new Date().toISOString() })
        .eq('integration_id', integration.id)
        .eq('event_id', eventId);
      await db
        .from('meta_integrations')
        .update({ last_event_at: new Date().toISOString(), last_error: null })
        .eq('id', integration.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao enviar o evento para a Meta';
      await db
        .from('meta_conversion_events')
        .update({ status: 'failed', error_message: message })
        .eq('integration_id', integration.id)
        .eq('event_id', eventId);
      await db.from('meta_integrations').update({ last_error: message }).eq('id', integration.id);
    }
  }
}

export async function sendMetaEventForStage(input: MetaStageEventInput): Promise<void> {
  const db = supabaseAdmin();
  const [{ data: stage, error: stageError }, { data: integrations, error: integrationsError }] =
    await Promise.all([
      db
        .from('pipeline_stages')
        .select('stage_type')
        .eq('id', input.stageId)
        .eq('pipeline_id', input.pipelineId)
        .maybeSingle(),
      db
        .from('meta_integrations')
        .select('id')
        .eq('account_id', input.accountId)
        .eq('pipeline_id', input.pipelineId)
        .eq('is_active', true),
    ]);
  if (stageError) throw stageError;
  if (integrationsError) throw integrationsError;

  const eventName = getMetaEventForStageType(stage?.stage_type);
  if (!eventName) return;
  if (eventName === QUALIFIED_LEAD) {
    // Once per lead, with the identifier the lead arrived with.
    await sendQualifiedLead(db, input.dealId);
    return;
  }
  for (const integration of integrations ?? []) {
    await sendMetaEvent({ ...input, eventName }, integration.id);
  }
}

export async function retryMetaEvent(eventId: string, accountId: string): Promise<{
  status: 'sent' | 'failed';
  response?: Record<string, unknown>;
  error?: string;
}> {
  const db = supabaseAdmin();
  const { data: event } = await db
    .from('meta_conversion_events')
    .select('id, integration_id, payload, attempts, status')
    .eq('id', eventId)
    .eq('account_id', accountId)
    .eq('status', 'failed')
    .maybeSingle();
  if (!event) throw new Error('Evento da Meta com falha não encontrado');

  const { data: integration } = event.integration_id
    ? await db
        .from('meta_integrations')
        .select('id, access_token_encrypted, dataset_id, api_version, is_active')
        .eq('id', event.integration_id)
        .eq('account_id', accountId)
        .maybeSingle()
    : { data: null };
  // No integration: WhatsApp ad event sent with the environment's dataset.
  const userData = (event.payload as { user_data?: Record<string, unknown> } | null)?.user_data;
  const fromEnv = event.integration_id
    ? null
    : ctwaDestinationFromEnv(userData?.whatsapp_business_account_id as string | undefined);
  if (!fromEnv && !integration?.is_active) throw new Error('A integração com a Meta não está ativa');

  const attempts = Number(event.attempts ?? 0) + 1;
  await db
    .from('meta_conversion_events')
    .update({ status: 'pending', attempts, error_message: null })
    .eq('id', event.id);

  try {
    const responseBody = await postMetaEvent(
      fromEnv ?? {
        datasetId: integration!.dataset_id,
        accessToken: decrypt(integration!.access_token_encrypted),
        apiVersion: integration!.api_version,
      },
      event.payload,
    );

    await db
      .from('meta_conversion_events')
      .update({ status: 'sent', meta_response: responseBody, sent_at: new Date().toISOString() })
      .eq('id', event.id);
    if (integration) {
      await db
        .from('meta_integrations')
        .update({ last_event_at: new Date().toISOString(), last_error: null })
        .eq('id', integration.id);
    }
    return { status: 'sent', response: responseBody };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha ao enviar o evento para a Meta';
    await db
      .from('meta_conversion_events')
      .update({ status: 'failed', error_message: message })
      .eq('id', event.id);
    if (integration) await db.from('meta_integrations').update({ last_error: message }).eq('id', integration.id);
    return { status: 'failed', error: message };
  }
}
