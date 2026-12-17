import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';

import { resolveAuditUserId } from '@/lib/api/v1/contacts';
import { runAutomationsForTrigger } from '@/lib/automations/engine';
import { addContactTagAndDispatch } from '@/lib/contacts/tag-events';
import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';
import {
  readWebhookPath,
  stringifyWebhookValue,
} from '@/lib/integrations/universal-webhook';

type UniversalMapping = {
  source_field_id: string;
  target_type: string;
  target_key: string;
  is_required: boolean;
};

type UniversalIntegration = {
  id: string;
  account_id: string;
  pipeline_id: string;
  source_label: string | null;
};

type ExistingContact = {
  id: string;
  phone: string | null;
  name: string | null;
  email: string | null;
  company: string | null;
};

function readMappedValue(payload: unknown, path: string): string | null {
  return stringifyWebhookValue(readWebhookPath(payload, path));
}

async function findContact(
  db: SupabaseClient,
  accountId: string,
  phone: string | null,
  email: string | null
): Promise<ExistingContact | null> {
  if (phone) {
    const { data, error } = await db
      .from('contacts')
      .select('id, phone, name, email, company')
      .eq('account_id', accountId)
      .eq('phone_normalized', phone)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error('Não foi possível buscar o contato pelo telefone');
    if (data) return data as ExistingContact;
  }

  if (email) {
    const { data, error } = await db
      .from('contacts')
      .select('id, phone, name, email, company')
      .eq('account_id', accountId)
      .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
      .limit(1)
      .maybeSingle();
    if (error) throw new Error('Não foi possível buscar o contato pelo e-mail');
    if (data) return data as ExistingContact;
  }

  return null;
}

type EventLabel = {
  id: string;
  name: string;
  color: string;
  webhook_move_stage_id: string | null;
};

function readEventName(payload: unknown): string | null {
  for (const path of ['event', 'event_name', 'type']) {
    const value = readMappedValue(payload, path);
    if (value) return value.trim();
  }
  return null;
}

type EventLabelRule = EventLabel & {
  webhook_condition_path: string | null;
  webhook_condition_value: string | null;
};

// A label with a matching condition wins over a label without one.
async function findEventLabel(
  db: SupabaseClient,
  accountId: string,
  eventName: string,
  payload: unknown
): Promise<EventLabel | null> {
  const { data, error } = await db
    .from('deal_labels')
    .select('id, name, color, webhook_move_stage_id, webhook_condition_path, webhook_condition_value')
    .eq('account_id', accountId)
    .eq('webhook_event', eventName);
  if (error) throw new Error('Não foi possível buscar o marcador do evento');
  const rules = (data ?? []) as EventLabelRule[];

  const matched = rules.find((rule) => {
    if (!rule.webhook_condition_path) return false;
    const actual = readMappedValue(payload, rule.webhook_condition_path);
    return (
      actual !== null &&
      actual.trim().toLowerCase() ===
        (rule.webhook_condition_value ?? '').trim().toLowerCase()
    );
  });
  const fallback = rules.find((rule) => !rule.webhook_condition_path);
  const chosen = matched ?? fallback;
  if (!chosen) return seedDefaultEventLabel(db, accountId, eventName, payload);
  return {
    id: chosen.id,
    name: chosen.name,
    color: chosen.color,
    webhook_move_stage_id: chosen.webhook_move_stage_id,
  };
}

const DEFAULT_METHOD_PATH = 'data.paymentMethod';

function readPaymentMethod(payload: unknown): string | null {
  const raw =
    readMappedValue(payload, DEFAULT_METHOD_PATH) ??
    readMappedValue(payload, 'data.payment.method');
  return raw ? raw.trim().toLowerCase() : null;
}

type DefaultLabelSpec = {
  name: string;
  color: string;
  conditionValue: string | null;
};

// Built-in labels used when the account has no label configured for an event.
function defaultLabelSpec(
  eventName: string,
  payload: unknown
): DefaultLabelSpec | null {
  if (eventName === 'myeduzz.invoice_paid') {
    return { name: 'Pago', color: '#61bd4f', conditionValue: null };
  }
  if (eventName === 'myeduzz.invoice_opened') {
    const method = readPaymentMethod(payload);
    if (!method) return null;
    if (method === 'pix') {
      return { name: 'Pix gerado', color: '#f2d600', conditionValue: method };
    }
    if (method.includes('bankslip')) {
      return { name: 'Boleto gerado', color: '#ff9f1a', conditionValue: method };
    }
    if (method === 'creditcard') {
      return { name: 'Cartão cadastrado', color: '#0079bf', conditionValue: method };
    }
    return { name: 'Fatura gerada', color: '#344563', conditionValue: method };
  }
  return null;
}

async function seedDefaultEventLabel(
  db: SupabaseClient,
  accountId: string,
  eventName: string,
  payload: unknown
): Promise<EventLabel | null> {
  const spec = defaultLabelSpec(eventName, payload);
  if (!spec) return null;

  const rule = {
    webhook_event: eventName,
    webhook_condition_path: spec.conditionValue ? DEFAULT_METHOD_PATH : null,
    webhook_condition_value: spec.conditionValue,
  };
  const columns = 'id, name, color, webhook_move_stage_id';

  const lookupByRule = async () => {
    let query = db
      .from('deal_labels')
      .select(columns)
      .eq('account_id', accountId)
      .eq('webhook_event', eventName);
    query = rule.webhook_condition_path
      ? query
          .eq('webhook_condition_path', rule.webhook_condition_path)
          .eq('webhook_condition_value', spec.conditionValue as string)
      : query.is('webhook_condition_path', null);
    const { data } = await query.limit(1).maybeSingle();
    return (data as EventLabel | null) ?? null;
  };

  // Adopt a manually created label with the same name instead of duplicating it.
  const { data: sameName } = await db
    .from('deal_labels')
    .select('id')
    .eq('account_id', accountId)
    .is('webhook_event', null)
    .ilike('name', spec.name.replace(/[\\%_]/g, '\\$&'))
    .limit(1)
    .maybeSingle();
  if (sameName) {
    const { data: adopted, error } = await db
      .from('deal_labels')
      .update(rule)
      .eq('id', sameName.id)
      .select(columns)
      .single();
    if (!error && adopted) return adopted as EventLabel;
    return lookupByRule();
  }

  const { data: created, error } = await db
    .from('deal_labels')
    .insert({
      account_id: accountId,
      name: spec.name,
      color: spec.color,
      ...rule,
    })
    .select(columns)
    .single();
  if (error?.code === '23505') return lookupByRule();
  if (error || !created) throw new Error('Não foi possível criar o marcador padrão do evento');
  return created as EventLabel;
}

// Moves the deal to the label's stage, only within the deal's own pipeline.
// Returns the stage id when the deal actually moved.
async function moveDealToLabelStage(
  db: SupabaseClient,
  input: { accountId: string; dealId: string; label: EventLabel }
): Promise<{ pipelineId: string; stageId: string } | null> {
  const stageId = input.label.webhook_move_stage_id;
  if (!stageId) return null;

  const { data: deal } = await db
    .from('deals')
    .select('pipeline_id, stage_id')
    .eq('id', input.dealId)
    .eq('account_id', input.accountId)
    .maybeSingle();
  if (!deal || deal.stage_id === stageId) return null;

  const { data: stage } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('id', stageId)
    .eq('pipeline_id', deal.pipeline_id)
    .maybeSingle();
  if (!stage) return null;

  const { error } = await db
    .from('deals')
    .update({ stage_id: stageId })
    .eq('id', input.dealId)
    .eq('account_id', input.accountId);
  if (error) throw new Error('Não foi possível mover o negócio para a etapa do marcador');
  return { pipelineId: deal.pipeline_id as string, stageId };
}

// Replace semantics: the deal keeps only the latest event label.
async function applyEventLabelToDeal(
  db: SupabaseClient,
  input: { accountId: string; dealId: string; label: EventLabel }
): Promise<void> {
  const { data: eventLabels, error } = await db
    .from('deal_labels')
    .select('id')
    .eq('account_id', input.accountId)
    .not('webhook_event', 'is', null);
  if (error) throw new Error('Não foi possível listar os marcadores do evento');

  const otherIds = ((eventLabels ?? []) as { id: string }[])
    .map((l) => l.id)
    .filter((id) => id !== input.label.id);
  if (otherIds.length > 0) {
    const { error: delError } = await db
      .from('deal_label_links')
      .delete()
      .eq('deal_id', input.dealId)
      .in('label_id', otherIds);
    if (delError) throw new Error('Não foi possível remover os marcadores antigos do evento');
  }

  const { error: linkError } = await db.from('deal_label_links').upsert(
    {
      deal_id: input.dealId,
      label_id: input.label.id,
      account_id: input.accountId,
    },
    { onConflict: 'deal_id,label_id', ignoreDuplicates: true }
  );
  if (linkError) throw new Error('Não foi possível aplicar o marcador do evento');
}

// Mirrors the event label as a contact tag so tag_added automations can use it.
async function syncEventContactTag(
  db: SupabaseClient,
  input: {
    accountId: string;
    contactId: string;
    auditUserId: string;
    label: EventLabel;
  }
): Promise<void> {
  const { data: eventLabels } = await db
    .from('deal_labels')
    .select('name')
    .eq('account_id', input.accountId)
    .not('webhook_event', 'is', null);
  const otherNames = ((eventLabels ?? []) as { name: string }[])
    .map((l) => l.name)
    .filter((n) => n !== input.label.name);

  if (otherNames.length > 0) {
    const { data: oldTags } = await db
      .from('tags')
      .select('id')
      .eq('account_id', input.accountId)
      .in('name', otherNames);
    const oldIds = ((oldTags ?? []) as { id: string }[]).map((t) => t.id);
    if (oldIds.length > 0) {
      await db
        .from('contact_tags')
        .delete()
        .eq('contact_id', input.contactId)
        .in('tag_id', oldIds);
    }
  }

  let { data: tag } = await db
    .from('tags')
    .select('id')
    .eq('account_id', input.accountId)
    .eq('name', input.label.name)
    .limit(1)
    .maybeSingle();
  if (!tag) {
    const { data: created, error } = await db
      .from('tags')
      .insert({
        account_id: input.accountId,
        user_id: input.auditUserId,
        name: input.label.name,
        color: input.label.color,
      })
      .select('id')
      .single();
    if (error || !created) throw new Error('Não foi possível criar o marcador do evento');
    tag = created;
  }

  await addContactTagAndDispatch({
    db,
    accountId: input.accountId,
    contactId: input.contactId,
    tagId: (tag as { id: string }).id,
  });
}

export async function processUniversalLeadEvent(
  db: SupabaseClient,
  integration: UniversalIntegration,
  eventId: string,
  payload: unknown
): Promise<'processed' | 'awaiting_mapping' | 'failed'> {
  const { data: existingEvent, error: eventLookupError } = await db
    .from('lead_integration_events')
    .select('deal_id, contact_id')
    .eq('id', eventId)
    .maybeSingle();
  if (eventLookupError) throw new Error('Não foi possível carregar o evento do webhook');
  if (existingEvent?.deal_id) {
    // Already has a card: just apply an event label created after the fact.
    const eventName = readEventName(payload);
    const label = eventName
      ? await findEventLabel(db, integration.account_id, eventName, payload)
      : null;
    if (label) {
      await applyEventLabelToDeal(db, {
        accountId: integration.account_id,
        dealId: existingEvent.deal_id as string,
        label,
      });
      const moved = await moveDealToLabelStage(db, {
        accountId: integration.account_id,
        dealId: existingEvent.deal_id as string,
        label,
      });
      if (moved && existingEvent.contact_id) {
        await runAutomationsForTrigger({
          accountId: integration.account_id,
          triggerType: 'deal_stage_entered',
          contactId: existingEvent.contact_id as string,
          context: {
            deal_id: existingEvent.deal_id as string,
            pipeline_id: moved.pipelineId,
            stage_id: moved.stageId,
          },
        });
      }
      if (existingEvent.contact_id) {
        const auditUserId = await resolveAuditUserId(db, integration.account_id);
        await syncEventContactTag(db, {
          accountId: integration.account_id,
          contactId: existingEvent.contact_id as string,
          auditUserId,
          label,
        });
      }
    }
    return 'processed';
  }

  const { data: mappings, error: mappingsError } = await db
    .from('lead_integration_mappings')
    .select('source_field_id, target_type, target_key, is_required')
    .eq('integration_id', integration.id);
  if (mappingsError) throw new Error('Não foi possível carregar os campos do webhook');
  const mappingRows = (mappings ?? []) as unknown as UniversalMapping[];
  if (!mappingRows.length) return 'awaiting_mapping';

  const values = mappingRows.map((mapping) => ({
    ...mapping,
    value: readMappedValue(payload, mapping.source_field_id),
  }));
  const missing = values
    .filter((mapping) => mapping.is_required && !mapping.value)
    .map((mapping) => mapping.source_field_id);
  if (missing.length) {
    await db
      .from('lead_integration_events')
      .update({
        status: 'failed',
        error_message: `Campos obrigatórios ausentes: ${missing.join(', ')}`,
      })
      .eq('id', eventId);
    return 'failed';
  }

  const valueFor = (targetType: string, targetKey: string) =>
    values.find(
      (mapping) =>
        mapping.target_type === targetType && mapping.target_key === targetKey
    )?.value ?? null;
  const rawPhone = valueFor('contact', 'phone');
  const rawEmail = valueFor('contact', 'email')?.trim().toLowerCase() ?? null;
  const email =
    rawEmail &&
    rawEmail.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
      ? rawEmail
      : null;
  const sanitizedPhone = rawPhone ? sanitizePhoneForMeta(rawPhone) : '';
  const phone =
    sanitizedPhone && isValidE164(sanitizedPhone) ? sanitizedPhone : null;

  if (!phone && !email) {
    await db
      .from('lead_integration_events')
      .update({
        status: 'failed',
        error_message:
          'Não foi possível identificar o contato: mapeie um telefone ou e-mail.',
      })
      .eq('id', eventId);
    return 'failed';
  }

  const auditUserId = await resolveAuditUserId(db, integration.account_id);
  let existingContact = await findContact(
    db,
    integration.account_id,
    phone,
    email
  );
  if (!existingContact) {
    const { data: contact, error: contactError } = await db
      .from('contacts')
      .insert({
        account_id: integration.account_id,
        user_id: auditUserId,
        phone,
        name: valueFor('contact', 'name') ?? email ?? phone,
        email,
        company: valueFor('contact', 'company'),
        lead_source: 'webhook',
      })
      .select('id')
      .single();
    if (contactError || !contact) {
      if (contactError?.code === '23505') {
        existingContact = await findContact(
          db,
          integration.account_id,
          phone,
          email
        );
      }
      if (!existingContact) throw new Error('Não foi possível criar o contato do webhook');
    } else {
      existingContact = {
        id: contact.id as string,
        phone,
        name: valueFor('contact', 'name'),
        email,
        company: valueFor('contact', 'company'),
      };
    }
  }
  const contactId = existingContact.id;
  const contactUpdates = {
    ...(existingContact.phone ? {} : phone ? { phone } : {}),
    ...(existingContact.name
      ? {}
      : valueFor('contact', 'name')
        ? { name: valueFor('contact', 'name') }
        : {}),
    ...(existingContact.email ? {} : email ? { email } : {}),
    ...(existingContact.company
      ? {}
      : valueFor('contact', 'company')
        ? { company: valueFor('contact', 'company') }
        : {}),
  };
  if (Object.keys(contactUpdates).length) {
    const { error: contactUpdateError } = await db
      .from('contacts')
      .update(contactUpdates)
      .eq('id', contactId);
    if (contactUpdateError) throw new Error('Não foi possível atualizar o contato do webhook');
  }

  for (const mapping of values) {
    if (mapping.target_type !== 'contact_custom_field' || !mapping.value) {
      continue;
    }
    const { data: existingField, error: fieldLookupError } = await db
      .from('custom_fields')
      .select('id')
      .eq('account_id', integration.account_id)
      .eq('field_name', mapping.target_key)
      .maybeSingle();
    if (fieldLookupError) throw new Error('Não foi possível buscar o campo personalizado');
    let customFieldId = existingField?.id as string | undefined;
    if (!customFieldId) {
      const { data: createdField, error: fieldError } = await db
        .from('custom_fields')
        .insert({
          account_id: integration.account_id,
          user_id: auditUserId,
          field_name: mapping.target_key,
          field_type: 'text',
        })
        .select('id')
        .single();
      if (fieldError || !createdField) {
        throw new Error('Não foi possível criar o campo personalizado');
      }
      customFieldId = createdField.id as string;
    }
    const { error: valueError } = await db
      .from('contact_custom_values')
      .upsert(
        {
          contact_id: contactId,
          custom_field_id: customFieldId,
          value: mapping.value,
        },
        { onConflict: 'contact_id,custom_field_id' }
      );
    if (valueError) throw new Error('Failed to save custom field value');
  }

  const { data: stage, error: stageError } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', integration.pipeline_id)
    .order('position')
    .limit(1)
    .single();
  if (stageError || !stage)
    throw new Error('O funil integrado não tem etapas');

  const eventName = readEventName(payload);
  const eventLabel = eventName
    ? await findEventLabel(db, integration.account_id, eventName, payload)
    : null;

  let dealId: string | null = null;
  let createdDeal = false;
  if (eventLabel) {
    const { data: openDeal, error: openDealError } = await db
      .from('deals')
      .select('id')
      .eq('account_id', integration.account_id)
      .eq('pipeline_id', integration.pipeline_id)
      .eq('contact_id', contactId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (openDealError) throw new Error('Não foi possível buscar o negócio existente');
    dealId = (openDeal?.id as string | undefined) ?? null;
  }

  if (!dealId) {
    const { data: deal, error: dealError } = await db
      .from('deals')
      .insert({
        user_id: auditUserId,
        account_id: integration.account_id,
        pipeline_id: integration.pipeline_id,
        stage_id: stage.id,
        contact_id: contactId,
        title:
          valueFor('contact', 'name') ??
          valueFor('deal', 'title') ??
          email ??
          phone ??
          'Novo lead',
        notes: valueFor('deal', 'notes'),
        source: integration.source_label,
        value: 0,
        status: 'open',
      })
      .select('id')
      .single();
    if (dealError || !deal) throw new Error('Não foi possível criar o negócio do webhook');
    dealId = deal.id as string;
    createdDeal = true;
  }

  let movedStageId: string | null = null;
  if (eventLabel) {
    await applyEventLabelToDeal(db, {
      accountId: integration.account_id,
      dealId,
      label: eventLabel,
    });
    const moved = await moveDealToLabelStage(db, {
      accountId: integration.account_id,
      dealId,
      label: eventLabel,
    });
    movedStageId = moved?.stageId ?? null;
  }
  const enteredStageId = movedStageId ?? (createdDeal ? stage.id : null);

  const { error: updateError } = await db
    .from('lead_integration_events')
    .update({
      status: 'processed',
      error_message: null,
      processed_at: new Date().toISOString(),
      contact_id: contactId,
      deal_id: dealId,
    })
    .eq('id', eventId);
  if (updateError) throw new Error('Não foi possível marcar o evento do webhook como processado');

  after(async () => {
    if (eventLabel) {
      try {
        await syncEventContactTag(db, {
          accountId: integration.account_id,
          contactId,
          auditUserId,
          label: eventLabel,
        });
      } catch (error) {
        console.error('Failed to sync webhook event contact tag:', error);
      }
    }
    if (enteredStageId) {
      await runAutomationsForTrigger({
        accountId: integration.account_id,
        triggerType: 'deal_stage_entered',
        contactId,
        context: {
          deal_id: dealId,
          pipeline_id: integration.pipeline_id,
          stage_id: enteredStageId,
        },
      });
    }
  });

  await db
    .from('lead_integrations')
    .update({ last_received_at: new Date().toISOString() })
    .eq('id', integration.id);

  return 'processed';
}
