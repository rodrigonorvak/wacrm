import type { SupabaseClient } from '@supabase/supabase-js';
import {
  configureNotifications,
  createCustomer,
  createPayment,
  createSubscription,
  updateSubscriptionValue,
} from './asaas';
import { createDocument, documentStatus, signatureLink } from './autentique';
import {
  decryptJson,
  decryptText,
  encryptJson,
  encryptText,
  hashToken,
  newFormToken,
  randomPassword,
} from './crypto';
import { saveBirthDate } from './birthday';
import { emailHtml, pushToOwner, sendContractEmail, sendContractWhatsApp } from './notify';
import {
  CONTRACT_MESSAGES,
  SENT_TO_SIGN_STEP,
  WHATSAPP_STEPS,
  dueSignReminder,
  failedWhatsAppSteps,
  reminderStep,
  type ContractMessage,
  type WhatsAppStep,
} from './messages';
import { MODEL_COLUMNS, type ContractModel } from './models';
import { todayIso } from './money';
import { contractPdf } from './pdf';
import {
  asaasKey,
  autentiqueKey,
  loadPlugin,
  pluginMissing,
  pluginTemplate,
  siteUrl,
  type ContractPluginRow,
} from './plugin';
import { asaasPlan, pendingFirstPayment } from './schedule';
import { contractFlags, contractVariables, renderTemplate } from './template';
import {
  describeLength,
  formatBrl,
  formatDateBr,
  type ClientData,
  type ContractEvent,
  type ContractStatus,
  type ContractTerms,
} from './types';

const FORM_TTL_DAYS = 15;
const ACCESS_TTL_DAYS = 7;

export const CONTRACT_COLUMNS =
  'id, account_id, deal_id, contact_id, created_by, status, lead_name, paid_amount, terms, model_name, contract_body, asaas_charges, form_token_hash, form_token_enc, form_expires_at, client_data_enc, autentique_document_id, client_sign_link, contractor_sign_link, client_signed_at, contractor_signed_at, asaas_customer_id, asaas_installment_payment_id, asaas_subscription_id, client_user_id, client_account_id, welcome_sent_at, access_token_hash, access_token_enc, access_expires_at, access_used_at, last_error, events, created_at, updated_at';

export interface ContractRow {
  id: string;
  account_id: string;
  deal_id: string | null;
  contact_id: string | null;
  created_by: string | null;
  status: ContractStatus;
  lead_name: string;
  paid_amount: number | null;
  terms: ContractTerms;
  model_name: string;
  /** Text chosen at the sale; later edits to the model don't change it. */
  contract_body: string;
  asaas_charges: Record<string, string>;
  form_token_hash: string;
  form_token_enc: string;
  form_expires_at: string;
  client_data_enc: string | null;
  autentique_document_id: string | null;
  client_sign_link: string | null;
  contractor_sign_link: string | null;
  client_signed_at: string | null;
  contractor_signed_at: string | null;
  asaas_customer_id: string | null;
  asaas_installment_payment_id: string | null;
  asaas_subscription_id: string | null;
  client_user_id: string | null;
  client_account_id: string | null;
  welcome_sent_at: string | null;
  access_token_hash: string | null;
  access_token_enc: string | null;
  access_expires_at: string | null;
  access_used_at: string | null;
  last_error: string | null;
  events: ContractEvent[];
  created_at: string;
  updated_at: string;
}

export class ContractError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function formUrl(token: string): string {
  return `${siteUrl()}/contrato/${token}`;
}

export function accessUrl(token: string): string {
  return `${siteUrl()}/contrato/acesso/${token}`;
}

/** Fixed address on our domain that opens the signature page (Meta needs it for the button). */
export function signUrl(token: string): string {
  return `${siteUrl()}/contrato/assinar/${token}`;
}

function event(step: string, ok: boolean, detail?: string): ContractEvent {
  return { at: new Date().toISOString(), step, ok, ...(detail ? { detail } : {}) };
}

async function loadContract(db: SupabaseClient, id: string): Promise<ContractRow> {
  const { data, error } = await db.from('contracts').select(CONTRACT_COLUMNS).eq('id', id).maybeSingle();
  if (error || !data) throw new ContractError('Contrato não encontrado', 404);
  return data as ContractRow;
}

/** Saves fields and appends events in one write (read-modify-write on events). */
async function update(
  db: SupabaseClient,
  contract: ContractRow,
  fields: Partial<ContractRow>,
  ...events: ContractEvent[]
): Promise<ContractRow> {
  const next = { ...fields, ...(events.length ? { events: [...contract.events, ...events].slice(-80) } : {}) };
  const { data, error } = await db.from('contracts').update(next).eq('id', contract.id).select(CONTRACT_COLUMNS).single();
  if (error || !data) throw new Error(`contracts update: ${error?.message}`);
  return data as ContractRow;
}

// ---------------------------------------------------------------------------
// 1. Card moved to "Pago": create the contract and send the form link.
// ---------------------------------------------------------------------------

export async function startContract(
  db: SupabaseClient,
  input: { accountId: string; userId: string; dealId: string; paidAmount: number | null; terms: ContractTerms; modelId?: string | null },
): Promise<{ contract: ContractRow; formLink: string; whatsappMessageId: string | null }> {
  const plugin = await loadPlugin(db, input.accountId);
  const missing = pluginMissing(plugin);
  if (missing.length) throw new ContractError(`Falta configurar: ${missing.join(', ')}.`);

  const { data: deal } = await db
    .from('deals')
    .select('id, title, contact_id, contact:contacts(id, name, email, phone)')
    .eq('id', input.dealId)
    .eq('account_id', input.accountId)
    .maybeSingle();
  if (!deal) throw new ContractError('Lead não encontrado', 404);
  const contact = (Array.isArray(deal.contact) ? deal.contact[0] : deal.contact) as
    | { id: string; name: string | null; email: string | null; phone: string | null }
    | null;

  const { data: open } = await db
    .from('contracts')
    .select('id')
    .eq('deal_id', input.dealId)
    .in('status', ['awaiting_form', 'sending_to_sign', 'awaiting_signatures', 'finalizing'])
    .limit(1);
  if (open?.length) throw new ContractError('Este lead já tem um contrato em andamento.', 409);

  let model: ContractModel | null = null;
  if (input.modelId) {
    const { data } = await db
      .from('contract_models')
      .select(MODEL_COLUMNS)
      .eq('id', input.modelId)
      .eq('account_id', input.accountId)
      .maybeSingle();
    if (!data) throw new ContractError('Modelo de contrato não encontrado.', 404);
    model = data as ContractModel;
  }

  const token = newFormToken();
  const leadName = (contact?.name || deal.title || 'Cliente').trim();
  const { data: created, error } = await db
    .from('contracts')
    .insert({
      account_id: input.accountId,
      deal_id: deal.id,
      contact_id: contact?.id ?? null,
      created_by: input.userId,
      status: 'awaiting_form',
      lead_name: leadName,
      paid_amount: input.paidAmount,
      terms: input.terms,
      model_name: model?.name ?? '',
      contract_body: model?.body.trim() || pluginTemplate(plugin!),
      form_token_hash: hashToken(token),
      form_token_enc: encryptText(token),
      form_expires_at: new Date(Date.now() + FORM_TTL_DAYS * 86_400_000).toISOString(),
      events: [event('Contrato iniciado', true, `Mensalidade ${formatBrl(input.terms.monthly_value)}, ${describeLength(input.terms)}${model ? ` (modelo ${model.name})` : ''}`)],
    })
    .select(CONTRACT_COLUMNS)
    .single();
  if (error || !created) throw new Error(`contracts insert: ${error?.message}`);

  // The card shows what is still open from the first payment.
  const pending = pendingFirstPayment(input.terms);
  if (pending) {
    const { error: dealError } = await db
      .from('deals')
      .update({ payment_due_date: pending })
      .eq('id', deal.id)
      .eq('account_id', input.accountId);
    if (dealError) console.error('[contracts] payment_due_date:', dealError.message);
  }

  let contract = created as ContractRow;
  const link = formUrl(token);
  const firstName = leadName.split(/\s+/)[0];
  const outcomes: ContractEvent[] = [];
  let whatsappMessageId: string | null = null;
  if (contact?.email) {
    const result = await sendContractEmail(db, plugin!, {
      to: contact.email,
      subject: 'Seus dados para o contrato Malybo',
      text: `Olá, ${firstName}! Para gerarmos o seu contrato, preencha seus dados neste link seguro: ${link}`,
      html: emailHtml({
        title: `Olá, ${firstName}!`,
        paragraphs: [
          'Que bom ter você com a gente. Para gerarmos o seu contrato, precisamos de alguns dados.',
          'O formulário é seguro: suas informações vão direto para o contrato e não ficam expostas no nosso sistema.',
        ],
        buttonLabel: 'Preencher meus dados',
        buttonUrl: link,
      }),
    });
    outcomes.push(event('Link do formulário por e-mail', result.ok, result.detail));
  } else {
    outcomes.push(event('Link do formulário por e-mail', false, 'lead sem e-mail cadastrado'));
  }
  if (contact?.phone) {
    const result = await sendContractWhatsApp(
      db,
      input.accountId,
      contact.phone,
      leadName,
      { ...CONTRACT_MESSAGES.form, personName: firstName, link },
    );
    outcomes.push(event(WHATSAPP_STEPS.form, result.ok, result.detail));
    whatsappMessageId = result.messageId ?? null;
  } else {
    outcomes.push(event(WHATSAPP_STEPS.form, false, 'lead sem telefone cadastrado'));
  }
  contract = await update(db, contract, {}, ...outcomes);
  return { contract, formLink: link, whatsappMessageId };
}

// ---------------------------------------------------------------------------
// 2. Public form.
// ---------------------------------------------------------------------------

export async function contractByFormToken(db: SupabaseClient, token: string): Promise<ContractRow | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { data } = await db.from('contracts').select(CONTRACT_COLUMNS).eq('form_token_hash', hashToken(token)).maybeSingle();
  return (data as ContractRow | null) ?? null;
}

export async function formPrefill(db: SupabaseClient, contract: ContractRow) {
  if (!contract.contact_id) return { name: contract.lead_name, email: '', phone: '' };
  const { data } = await db.from('contacts').select('name, email, phone').eq('id', contract.contact_id).maybeSingle();
  return { name: data?.name ?? contract.lead_name, email: data?.email ?? '', phone: (data?.phone ?? '').replace(/\D/g, '') };
}

export async function submitClientForm(db: SupabaseClient, token: string, client: ClientData): Promise<void> {
  let contract = await contractByFormToken(db, token);
  if (!contract) throw new ContractError('Link inválido', 404);
  if (contract.status !== 'awaiting_form') throw new ContractError('Este formulário já foi enviado.', 409);
  if (new Date(contract.form_expires_at).getTime() < Date.now()) throw new ContractError('Este link expirou. Peça um novo.', 410);

  const plugin = await loadPlugin(db, contract.account_id);
  if (plugin && plugin.contractor_email.toLowerCase() === client.email) {
    throw new ContractError('Use um e-mail diferente do e-mail do contratado.');
  }

  // Claim: only one submission wins.
  const { data: claimed } = await db
    .from('contracts')
    .update({ status: 'sending_to_sign', client_data_enc: encryptJson(client) })
    .eq('id', contract.id)
    .eq('status', 'awaiting_form')
    .select(CONTRACT_COLUMNS)
    .maybeSingle();
  if (!claimed) throw new ContractError('Este formulário já foi enviado.', 409);
  contract = await update(db, claimed as ContractRow, {}, event('Cliente preencheu o formulário', true));
  const userId = contract.created_by ?? plugin?.owner_user_id;
  if (client.birth_date && contract.contact_id && userId) {
    try {
      await saveBirthDate(db, { accountId: contract.account_id, userId, contactId: contract.contact_id, birthDate: client.birth_date });
    } catch (error) {
      // The contract matters more: it goes on without the birthday.
      contract = await update(db, contract, {}, event('Salvar data de nascimento', false, error instanceof Error ? error.message : 'erro'));
    }
  }

  try {
    await sendToSignature(db, contract);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro';
    await update(db, await loadContract(db, contract.id), { status: 'failed', last_error: message }, event('Gerar contrato na Autentique', false, message));
  }
}

/**
 * The WhatsApp the lead already talks to us on. The one typed on the form may
 * have a typo, and Meta blocks it anyway when that number never wrote to us.
 */
async function clientPhone(db: SupabaseClient, contract: ContractRow, client: ClientData): Promise<string> {
  if (!contract.contact_id) return client.phone;
  const { data } = await db.from('contacts').select('phone').eq('id', contract.contact_id).maybeSingle();
  return data?.phone || client.phone;
}

async function sendToSignature(db: SupabaseClient, contract: ContractRow): Promise<void> {
  const plugin = await loadPlugin(db, contract.account_id);
  if (!plugin) throw new Error('Plugin não configurado');
  const apiKey = autentiqueKey(plugin);
  if (!apiKey) throw new Error('Chave da Autentique ausente');
  if (!contract.client_data_enc) throw new Error('Dados do cliente ausentes');
  const client = decryptJson<ClientData>(contract.client_data_enc);

  const vars = contractVariables({
    client,
    terms: contract.terms,
    paidAmount: contract.paid_amount,
    contractor: {
      name: plugin.contractor_name,
      document: plugin.contractor_document,
      rg: plugin.contractor_rg,
      cpf: plugin.contractor_cpf,
      address: plugin.contractor_address,
    },
  });
  const body = renderTemplate(contract.contract_body || pluginTemplate(plugin), vars, contractFlags(client, contract.terms));
  const title = `${plugin.contract_title} - ${client.name}`;
  const pdf = await contractPdf(title, body);

  const document = await createDocument({
    apiKey,
    sandbox: plugin.autentique_sandbox,
    name: title,
    message: 'Contrato de prestação de serviços Malybo para assinatura.',
    pdf,
    signerEmails: [client.email, plugin.contractor_email.toLowerCase()],
  });

  const linkFor = async (email: string) => {
    const signature = document.signatures.find((item) => item.email?.toLowerCase() === email);
    if (!signature) return null;
    return signature.link?.short_link ?? (await signatureLink(apiKey, signature.public_id));
  };
  const clientLink = await linkFor(client.email);
  const contractorLink = await linkFor(plugin.contractor_email.toLowerCase());

  const current = await update(
    db,
    contract,
    {
      status: 'awaiting_signatures',
      autentique_document_id: document.id,
      client_sign_link: clientLink,
      contractor_sign_link: contractorLink,
      last_error: null,
    },
    event(SENT_TO_SIGN_STEP, true, plugin.autentique_sandbox ? 'Autentique (modo teste)' : 'Autentique'),
  );

  const outcomes: ContractEvent[] = [];
  const firstName = client.name.split(/\s+/)[0];
  if (clientLink) {
    const result = await sendContractWhatsApp(
      db,
      contract.account_id,
      await clientPhone(db, contract, client),
      client.name,
      { ...CONTRACT_MESSAGES.sign, personName: firstName, link: signUrl(decryptText(contract.form_token_enc)) },
    );
    outcomes.push(event(WHATSAPP_STEPS.sign, result.ok, result.detail));
  }
  if (contractorLink && plugin.contractor_phone) {
    const result = await sendContractWhatsApp(
      db,
      contract.account_id,
      plugin.contractor_phone,
      plugin.contractor_name,
      { ...CONTRACT_MESSAGES.contractorSign, personName: client.name, link: signUrl(contract.id) },
    );
    outcomes.push(event(WHATSAPP_STEPS.contractorSign, result.ok, result.detail));
  }
  outcomes.push(event('Links de assinatura por e-mail', true, 'enviados pela Autentique para os dois'));
  await update(db, current, {}, ...outcomes);
  await pushToOwner(db, plugin, {
    title: 'Contrato pronto para assinar',
    body: `${client.name} preencheu os dados. Falta assinar.`,
    url: contractorLink ?? '/central/fluxos',
  });
}

// ---------------------------------------------------------------------------
// 3. Signatures (webhook or 10-min sync) and finalization.
// ---------------------------------------------------------------------------

export async function syncContract(db: SupabaseClient, contractId: string): Promise<ContractRow> {
  let contract = await loadContract(db, contractId);
  if (contract.status !== 'awaiting_signatures' || !contract.autentique_document_id) return contract;
  const plugin = await loadPlugin(db, contract.account_id);
  const apiKey = plugin ? autentiqueKey(plugin) : null;
  if (!plugin || !apiKey || !contract.client_data_enc) return contract;
  const client = decryptJson<ClientData>(contract.client_data_enc);
  const status = await documentStatus(apiKey, contract.autentique_document_id);
  const find = (email: string) => status.signatures.find((item) => item.email === email.toLowerCase());
  const clientSig = find(client.email);
  const contractorSig = find(plugin.contractor_email);

  if (clientSig?.rejected || contractorSig?.rejected) {
    return update(db, contract, { status: 'failed', last_error: 'Assinatura recusada' }, event('Assinatura recusada', false, clientSig?.rejected ? 'pelo cliente' : 'pelo contratado'));
  }
  const fields: Partial<ContractRow> = {};
  const events: ContractEvent[] = [];
  if (clientSig?.signed && !contract.client_signed_at) {
    fields.client_signed_at = clientSig.signed;
    events.push(event('Cliente assinou', true));
  }
  if (contractorSig?.signed && !contract.contractor_signed_at) {
    fields.contractor_signed_at = contractorSig.signed;
    events.push(event('Você assinou', true));
  }
  if (events.length) contract = await update(db, contract, fields, ...events);
  if (contract.client_signed_at && contract.contractor_signed_at) {
    return finalizeContract(db, contract.id);
  }
  return contract;
}

/**
 * Opens the signature page from our own link. The client uses the form token;
 * the contractor uses the contract id. Null while there is nothing to sign.
 */
export async function signRedirect(db: SupabaseClient, token: string): Promise<{ url: string | null; signed: boolean }> {
  let contract = await contractByFormToken(db, token);
  const isContractor = !contract && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token);
  if (isContractor) {
    const { data } = await db.from('contracts').select(CONTRACT_COLUMNS).eq('id', token).maybeSingle();
    contract = (data as ContractRow | null) ?? null;
  }
  if (!contract) return { url: null, signed: false };
  const signed = !!(isContractor ? contract.contractor_signed_at : contract.client_signed_at);
  const url = isContractor ? contract.contractor_sign_link : contract.client_sign_link;
  return { url: !signed && contract.status === 'awaiting_signatures' ? url : null, signed };
}

/** Reminds clients who have not signed yet, 8h, 12h and 24h after the contract was sent. */
export async function remindUnsignedContracts(db: SupabaseClient, now = Date.now()): Promise<number> {
  const { data, error } = await db
    .from('contracts')
    .select('id, events')
    .eq('status', 'awaiting_signatures')
    .is('client_signed_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`contracts reminders: ${error.message}`);
  let sent = 0;
  for (const row of data ?? []) {
    if (!dueSignReminder(row.events ?? [], now)) continue;
    try {
      // Checks Autentique first: whoever has just signed is not reminded.
      const contract = await syncContract(db, row.id);
      const hours = dueSignReminder(contract.events, now);
      if (!hours || contract.status !== 'awaiting_signatures' || contract.client_signed_at) continue;
      if (!contract.client_data_enc || !contract.client_sign_link) continue;
      // Claim before sending: two overlapping runs never remind twice.
      const { data: claimed } = await db
        .from('contracts')
        .update({ events: [...contract.events, event(reminderStep(hours), true, 'cliente ainda não assinou')].slice(-80) })
        .eq('id', contract.id)
        .eq('status', 'awaiting_signatures')
        .eq('updated_at', contract.updated_at)
        .select(CONTRACT_COLUMNS)
        .maybeSingle();
      if (!claimed) continue;
      const client = decryptJson<ClientData>(contract.client_data_enc);
      const result = await sendContractWhatsApp(db, contract.account_id, await clientPhone(db, contract, client), client.name, {
        ...CONTRACT_MESSAGES.signReminder,
        personName: client.name.split(/\s+/)[0],
        link: signUrl(decryptText(contract.form_token_enc)),
      });
      await update(db, claimed as ContractRow, {}, event(`Lembrete de ${hours}h por WhatsApp`, result.ok, result.detail));
      if (result.ok) sent++;
    } catch (cause) {
      console.error('[contracts/reminder]', row.id, cause instanceof Error ? cause.message : cause);
    }
  }
  return sent;
}

/** Who gets the message again, or null when it no longer makes sense. */
async function retryTarget(
  db: SupabaseClient,
  contract: ContractRow,
  step: WhatsAppStep,
): Promise<{ phone: string; name: string; message: ContractMessage & { personName: string; link: string } } | null> {
  const signing = contract.status === 'awaiting_signatures' && !!contract.client_data_enc;
  if (step === 'sign') {
    if (!signing || contract.client_signed_at || !contract.client_sign_link) return null;
    const client = decryptJson<ClientData>(contract.client_data_enc!);
    const link = signUrl(decryptText(contract.form_token_enc));
    return { phone: await clientPhone(db, contract, client), name: client.name, message: { ...CONTRACT_MESSAGES.sign, personName: client.name.split(/\s+/)[0], link } };
  }
  if (step === 'contractorSign') {
    if (!signing || contract.contractor_signed_at || !contract.contractor_sign_link) return null;
    const plugin = await loadPlugin(db, contract.account_id);
    if (!plugin?.contractor_phone) return null;
    const client = decryptJson<ClientData>(contract.client_data_enc!);
    return {
      phone: plugin.contractor_phone,
      name: plugin.contractor_name,
      message: { ...CONTRACT_MESSAGES.contractorSign, personName: client.name, link: signUrl(contract.id) },
    };
  }
  let link: string;
  if (step === 'form') {
    if (contract.status !== 'awaiting_form' || new Date(contract.form_expires_at).getTime() < Date.now()) return null;
    link = formUrl(decryptText(contract.form_token_enc));
  } else {
    if (contract.status !== 'completed' || !contract.access_token_enc || contract.access_used_at) return null;
    if (contract.access_expires_at && new Date(contract.access_expires_at).getTime() < Date.now()) return null;
    link = accessUrl(decryptText(contract.access_token_enc));
  }
  // The form data does not exist yet, or was already wiped: the contact has the phone.
  if (!contract.contact_id) return null;
  const { data: contact } = await db.from('contacts').select('name, phone').eq('id', contract.contact_id).maybeSingle();
  if (!contact?.phone) return null;
  const name = contact.name?.trim() || contract.lead_name;
  return { phone: contact.phone, name, message: { ...CONTRACT_MESSAGES[step], personName: name.split(/\s+/)[0], link } };
}

/** Sends again, at most once an hour, the WhatsApp messages Meta refused. */
export async function retryFailedWhatsApp(db: SupabaseClient, now = Date.now()): Promise<number> {
  const { data, error } = await db
    .from('contracts')
    .select('id, events')
    .in('status', ['awaiting_form', 'awaiting_signatures', 'completed'])
    .gte('updated_at', new Date(now - 30 * 86_400_000).toISOString())
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`contracts retry: ${error.message}`);
  let sent = 0;
  for (const row of data ?? []) {
    for (const step of failedWhatsAppSteps(row.events ?? [], now)) {
      try {
        const contract = await loadContract(db, row.id);
        if (!failedWhatsAppSteps(contract.events, now).includes(step)) continue;
        const target = await retryTarget(db, contract, step);
        if (!target) continue;
        // Claim before sending: overlapping runs never send twice.
        const { data: hits, error: claimError } = await db.rpc('hit_rate_limit', {
          p_key: `contract-retry:${contract.id}:${step}`,
          p_window_seconds: 3300,
        });
        if (claimError) throw new Error(claimError.message);
        if (Number(hits) !== 1) continue;
        const result = await sendContractWhatsApp(db, contract.account_id, target.phone, target.name, target.message);
        // Repeated failures are not logged, or they would fill the history.
        if (!result.ok) continue;
        await update(
          db,
          await loadContract(db, contract.id),
          step === 'welcome' ? { welcome_sent_at: new Date().toISOString() } : {},
          event(WHATSAPP_STEPS[step], true, `reenviado sozinho: ${result.detail}`),
        );
        sent++;
      } catch (cause) {
        console.error('[contracts/retry]', row.id, step, cause instanceof Error ? cause.message : cause);
      }
    }
  }
  return sent;
}

/** Idempotent: every step checks what was already done, so retry is safe. */
export async function finalizeContract(db: SupabaseClient, contractId: string): Promise<ContractRow> {
  const { data: claimed } = await db
    .from('contracts')
    .update({ status: 'finalizing', last_error: null })
    .eq('id', contractId)
    .in('status', ['awaiting_signatures', 'failed'])
    .not('client_signed_at', 'is', null)
    .not('contractor_signed_at', 'is', null)
    .select(CONTRACT_COLUMNS)
    .maybeSingle();
  if (!claimed) return loadContract(db, contractId);
  let contract = claimed as ContractRow;
  const plugin = await loadPlugin(db, contract.account_id);
  let step = 'Preparar finalização';
  try {
    if (!plugin) throw new Error('Plugin não configurado');
    if (!contract.client_data_enc) throw new Error('Dados do cliente já foram apagados');
    const client = decryptJson<ClientData>(contract.client_data_enc);
    const key = asaasKey(plugin);
    if (!key) throw new Error('Chave do Asaas ausente');
    const env = plugin.asaas_env;
    const terms = contract.terms;
    const reference = `contrato:${contract.id}`;
    const description = `Mensalidade Malybo - ${client.name}`;

    if (!contract.asaas_customer_id) {
      step = 'Criar cliente no Asaas';
      const customerId = await createCustomer(env, key, client, reference);
      contract = await update(db, contract, { asaas_customer_id: customerId }, event(step, true, env === 'sandbox' ? 'Asaas (modo teste)' : 'Asaas'));
      step = 'Configurar avisos do Asaas';
      try {
        await configureNotifications(env, key, customerId);
        contract = await update(db, contract, {}, event(step, true, 'WhatsApp 5 dias antes; sem aviso de alteração'));
      } catch (error) {
        contract = await update(db, contract, {}, event(step, false, error instanceof Error ? error.message : 'erro'));
      }
    }

    // The subscription comes last, so once it exists all charges are done.
    if (!contract.asaas_subscription_id) {
      const plan = asaasPlan(terms, todayIso());
      for (const single of plan.singles) {
        if (contract.asaas_charges[single.key]) continue;
        step = `Criar cobrança no Asaas (${single.label})`;
        const paymentId = await createPayment(env, key, {
          customer: contract.asaas_customer_id!,
          billingType: terms.billing_type,
          value: single.value,
          dueDate: single.dueDate,
          description: `${single.label} Malybo - ${client.name}`,
          externalReference: `${reference}:${single.key}`,
        });
        contract = await update(
          db,
          contract,
          { asaas_charges: { ...contract.asaas_charges, [single.key]: paymentId } },
          event(step, true, `${formatBrl(single.value)} em ${formatDateBr(single.dueDate)}`),
        );
      }
      if (plan.subscription) {
        step = 'Criar mensalidade no Asaas';
        const { value, nextDueDate, maxPayments } = plan.subscription;
        const subscriptionId = await createSubscription(env, key, {
          customer: contract.asaas_customer_id!,
          billingType: terms.billing_type,
          value,
          nextDueDate,
          maxPayments,
          description,
          externalReference: reference,
        });
        contract = await update(
          db,
          contract,
          { asaas_subscription_id: subscriptionId },
          event(step, true, `${maxPayments ? `${maxPayments}x` : 'todo mês,'} ${formatBrl(value)} a partir de ${formatDateBr(nextDueDate)}`),
        );
      }
    }

    if (!contract.client_user_id) {
      step = 'Criar conta do cliente';
      contract = await createClientAccount(db, plugin, contract, client);
    }

    if (!contract.welcome_sent_at && contract.access_token_enc) {
      step = 'Enviar boas-vindas';
      const link = accessUrl(decryptText(contract.access_token_enc));
      const appUrl = plugin.app_download_url || `${siteUrl()}/app/malybo-crm.apk`;
      const firstName = client.name.split(/\s+/)[0];
      const result = await sendContractEmail(db, plugin, {
        to: client.email,
        subject: 'Seu acesso ao sistema de gestão de marketing da Malybo',
        text: `Olá, ${firstName}! Você recebeu o acesso para criar uma conta no sistema de gestão de marketing da Malybo, para acompanhar os atendimentos, anúncios e vendas. Crie sua senha: ${link} . Depois instale o app para Android: ${appUrl}`,
        html: emailHtml({
          title: `Bem-vindo(a), ${firstName}!`,
          paragraphs: [
            'Você recebeu o acesso para criar uma conta no sistema de gestão de marketing da Malybo, para acompanhar os atendimentos, anúncios e vendas.',
            `Seu login é este e-mail: ${client.email}. Clique no botão para criar a sua senha (o link vale por ${ACCESS_TTL_DAYS} dias).`,
            `Depois, instale o app para Android: ${appUrl}`,
          ],
          buttonLabel: 'Criar minha senha',
          buttonUrl: link,
        }),
      });
      const whatsapp = await sendContractWhatsApp(
        db,
        contract.account_id,
        await clientPhone(db, contract, client),
        client.name,
        { ...CONTRACT_MESSAGES.welcome, personName: firstName, link },
      );
      contract = await update(
        db,
        contract,
        result.ok || whatsapp.ok ? { welcome_sent_at: new Date().toISOString() } : {},
        event('Boas-vindas por e-mail', result.ok, result.detail),
        event(WHATSAPP_STEPS.welcome, whatsapp.ok, whatsapp.detail),
      );
    }

    // Everything that needed the client's data is done: wipe it.
    contract = await update(
      db,
      contract,
      { status: 'completed', client_data_enc: null, last_error: null },
      event('Concluído', true, 'dados do cliente apagados do CRM'),
    );
    await pushToOwner(db, plugin, {
      title: 'Contrato concluído',
      body: `${contract.lead_name}: cobrança criada no Asaas e acesso enviado.`,
      url: '/central/fluxos',
    });
    return contract;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro';
    return update(db, await loadContract(db, contractId), { status: 'failed', last_error: `${step}: ${message}` }, event(step, false, message));
  }
}

async function createClientAccount(
  db: SupabaseClient,
  plugin: ContractPluginRow,
  contract: ContractRow,
  client: ClientData,
): Promise<ContractRow> {
  const company = client.person_type === 'PJ' ? client.name : `${client.name}`;
  const fullName = client.person_type === 'PJ' ? client.legal_rep_name : client.name;
  const { data: created, error } = await db.auth.admin.createUser({
    email: client.email,
    password: randomPassword(),
    email_confirm: true,
    user_metadata: { full_name: fullName, company, phone: client.phone },
  });

  if (error || !created.user) {
    if (/already|registered|exists/i.test(error?.message ?? '')) {
      const { data: profile } = await db.from('profiles').select('user_id, account_id').eq('email', client.email).maybeSingle();
      return update(
        db,
        contract,
        { client_user_id: profile?.user_id ?? null, client_account_id: profile?.account_id ?? null, welcome_sent_at: new Date().toISOString() },
        event('Criar conta do cliente', true, 'este e-mail já tinha conta; acesso mantido'),
      );
    }
    throw new Error(error?.message ?? 'falha ao criar usuário');
  }

  const userId = created.user.id;
  // Contract clients skip the manual approval queue.
  const { data: request } = await db.from('account_creation_requests').select('id, account_id').eq('user_id', userId).maybeSingle();
  let approved = false;
  if (request) {
    const { data: ok, error: approveError } = await db.rpc('approve_account_creation_request', {
      p_request_id: request.id,
      p_decided_by: plugin.owner_user_id ?? contract.created_by,
    });
    approved = !approveError && ok === true;
  }
  const token = newFormToken();
  return update(
    db,
    contract,
    {
      client_user_id: userId,
      client_account_id: request?.account_id ?? null,
      access_token_hash: hashToken(token),
      access_token_enc: encryptText(token),
      access_expires_at: new Date(Date.now() + ACCESS_TTL_DAYS * 86_400_000).toISOString(),
    },
    approved
      ? event('Criar conta do cliente', true, 'conta própria criada e aprovada')
      : event('Criar conta do cliente', false, 'conta criada, mas falta aprovar em Pedidos'),
  );
}

/** Client sets the password from the welcome link. */
export async function setClientPassword(db: SupabaseClient, token: string, password: string): Promise<{ email: string }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new ContractError('Link inválido', 404);
  const { data } = await db.from('contracts').select(CONTRACT_COLUMNS).eq('access_token_hash', hashToken(token)).maybeSingle();
  const contract = data as ContractRow | null;
  if (!contract || !contract.client_user_id) throw new ContractError('Link inválido', 404);
  if (contract.access_used_at) throw new ContractError('Este link já foi usado. Entre com seu e-mail e senha.', 409);
  if (contract.access_expires_at && new Date(contract.access_expires_at).getTime() < Date.now()) {
    throw new ContractError('Este link expirou. Use "Esqueci minha senha" na tela de login.', 410);
  }
  if (password.length < 8) throw new ContractError('A senha precisa ter pelo menos 8 caracteres.');
  const { data: user, error } = await db.auth.admin.updateUserById(contract.client_user_id, { password });
  if (error || !user.user) throw new Error(error?.message ?? 'falha ao salvar senha');
  await update(db, contract, { access_used_at: new Date().toISOString() }, event('Cliente criou a senha', true));
  return { email: user.user.email ?? '' };
}

export async function accessLinkInfo(db: SupabaseClient, token: string): Promise<{ valid: boolean; reason?: string }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { valid: false, reason: 'Link inválido.' };
  const { data } = await db.from('contracts').select('access_used_at, access_expires_at, client_user_id').eq('access_token_hash', hashToken(token)).maybeSingle();
  if (!data?.client_user_id) return { valid: false, reason: 'Link inválido.' };
  if (data.access_used_at) return { valid: false, reason: 'Este link já foi usado. Entre com seu e-mail e senha.' };
  if (data.access_expires_at && new Date(data.access_expires_at).getTime() < Date.now()) {
    return { valid: false, reason: 'Este link expirou. Use "Esqueci minha senha" na tela de login.' };
  }
  return { valid: true };
}

/** Admin/card view: never exposes the client's data. */
export function publicContract(contract: ContractRow) {
  let formLink: string | null = null;
  let accessLink: string | null = null;
  try {
    formLink = contract.status === 'awaiting_form' ? formUrl(decryptText(contract.form_token_enc)) : null;
    accessLink = contract.access_token_enc && !contract.access_used_at ? accessUrl(decryptText(contract.access_token_enc)) : null;
  } catch {
    // Key rotated: links are just not shown.
  }
  return {
    id: contract.id,
    deal_id: contract.deal_id,
    status: contract.status,
    lead_name: contract.lead_name,
    model_name: contract.model_name,
    paid_amount: contract.paid_amount,
    terms: contract.terms,
    form_link: formLink,
    client_sign_link: contract.status === 'awaiting_signatures' ? contract.client_sign_link : null,
    contractor_sign_link: contract.status === 'awaiting_signatures' ? contract.contractor_sign_link : null,
    client_signed_at: contract.client_signed_at,
    contractor_signed_at: contract.contractor_signed_at,
    asaas_customer_id: contract.asaas_customer_id,
    asaas_subscription_id: contract.asaas_subscription_id,
    access_link: accessLink,
    last_error: contract.last_error,
    events: contract.events,
    created_at: contract.created_at,
    updated_at: contract.updated_at,
  };
}

export async function cancelContract(db: SupabaseClient, contractId: string): Promise<ContractRow> {
  const contract = await loadContract(db, contractId);
  if (contract.status === 'completed' || contract.status === 'canceled') return contract;
  return update(db, contract, { status: 'canceled', client_data_enc: null }, event('Cancelado', true, 'dados do cliente apagados'));
}

/** The client reached the agreed goal: Asaas charges the full fee from the next due date. */
export async function confirmGoal(db: SupabaseClient, contractId: string): Promise<ContractRow> {
  const contract = await loadContract(db, contractId);
  const goal = contract.terms.goal;
  if (!goal) throw new ContractError('Este contrato não tem meta combinada.');
  if (goal.reached_at) return contract;
  if (contract.status !== 'completed' || !contract.asaas_subscription_id) {
    throw new ContractError('A meta só pode ser confirmada depois que o contrato estiver concluído.');
  }
  const plugin = await loadPlugin(db, contract.account_id);
  const key = plugin ? asaasKey(plugin) : null;
  if (!plugin || !key) throw new ContractError('Chave do Asaas ausente.');
  const { monthly_value } = contract.terms;
  try {
    await updateSubscriptionValue(plugin.asaas_env, key, contract.asaas_subscription_id, monthly_value);
  } catch (error) {
    throw new ContractError(`O Asaas não mudou o valor: ${error instanceof Error ? error.message : 'erro'}`, 502);
  }
  return update(
    db,
    contract,
    { terms: { ...contract.terms, goal: { ...goal, reached_at: new Date().toISOString() } } },
    event('Meta atingida', true, `${goal.text}: mensalidade passou para ${formatBrl(monthly_value)}`),
  );
}

/** "Tentar de novo" from the admin page. */
export async function retryContract(db: SupabaseClient, contractId: string): Promise<ContractRow> {
  const contract = await loadContract(db, contractId);
  if (contract.status !== 'failed') return contract;
  if (!contract.autentique_document_id) {
    if (!contract.client_data_enc) throw new ContractError('Sem dados do cliente para gerar o contrato.');
    const claimed = await update(db, contract, { status: 'sending_to_sign', last_error: null }, event('Nova tentativa', true));
    try {
      await sendToSignature(db, claimed);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'erro';
      return update(db, await loadContract(db, contractId), { status: 'failed', last_error: message }, event('Gerar contrato na Autentique', false, message));
    }
    return loadContract(db, contractId);
  }
  if (contract.client_signed_at && contract.contractor_signed_at) return finalizeContract(db, contractId);
  return update(db, contract, { status: 'awaiting_signatures', last_error: null }, event('Nova tentativa', true, 'voltou a aguardar assinaturas'));
}
