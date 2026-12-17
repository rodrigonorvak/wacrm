import type { SupabaseClient } from '@supabase/supabase-js';
import { isDeliverableUrl } from '@/lib/webhooks/ssrf';
import { buildMediaPath, MEDIA_MAX_BYTES } from '@/lib/storage/upload-media';
import { MIRROR_BUCKET, MIRROR_FOLDER, PRIVATE_MEDIA_PROXY_PREFIX } from '@/lib/whatsapp/mirror-inbound-media';
import { getCustomer, listAuthorizedInvoices, type AsaasInvoice } from './asaas';
import { addDays, moneyInput, todayIso } from './money';
import { pushToOwner, sendApprovedTemplate, toE164 } from './notify';
import { asaasKey, loadPlugin, type ContractPluginRow } from './plugin';

export const INVOICE_TEMPLATE = {
  name: 'malybo_nota_fiscal',
  body: 'Olá, {{1}}. Segue em anexo a nota fiscal dos serviços da Malybo, no valor de R$ {{2}}. Em caso de dúvida, responda a esta mensagem.',
  sample: ['Maria', '1.500,00'],
};

/** Hours of the day (Brazil) when an invoice may go out. */
const FIRST_HOUR = 8;
const LAST_HOUR = 20;
/** Per run (every 10 min), so the route ends in time; the next run continues. */
const MAX_PER_RUN = 5;
const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 3_600_000;
/** Authorized this long after being issued is no longer looked for. */
const LOOKBACK_DAYS = 30;

interface SendRow {
  invoice_id: string;
  status: 'sending' | 'sent' | 'failed';
  attempts: number;
  updated_at: string;
}

/** Never tried, or failed some time ago with attempts left. "sending" is never repeated. */
export function shouldSend(row: Pick<SendRow, 'status' | 'attempts' | 'updated_at'> | undefined, now: number): boolean {
  if (!row) return true;
  return row.status === 'failed' && row.attempts < MAX_ATTEMPTS && now - new Date(row.updated_at).getTime() >= RETRY_AFTER_MS;
}

/** The address comes from Asaas, but the city hall's site may redirect it. */
async function downloadPdf(address: string): Promise<Uint8Array> {
  let url = address;
  for (let hop = 0; hop < 4; hop++) {
    if (!url.startsWith('https://') || !(await isDeliverableUrl(url))) throw new Error('endereço da nota inválido');
    const response = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (next) {
      url = new URL(next, url).toString();
      continue;
    }
    if (!response.ok) throw new Error(`o PDF da nota respondeu ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MEDIA_MAX_BYTES) throw new Error('o PDF da nota passa de 16 MB');
    if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).indexOf('%PDF') < 0) throw new Error('o endereço da nota não abriu um PDF');
    return bytes;
  }
  throw new Error('endereço da nota redireciona demais');
}

/** True for the single run that gets to send this invoice now. */
async function claim(db: SupabaseClient, accountId: string, invoice: AsaasInvoice, previous: SendRow | undefined): Promise<boolean> {
  if (previous) {
    const { data, error } = await db
      .from('contract_invoice_sends')
      .update({ status: 'sending', attempts: previous.attempts + 1, updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
      .eq('invoice_id', invoice.id)
      .eq('status', 'failed')
      .eq('attempts', previous.attempts)
      .select('invoice_id');
    if (error) throw new Error(error.message);
    return !!data?.length;
  }
  const { error } = await db.from('contract_invoice_sends').insert({
    account_id: accountId,
    invoice_id: invoice.id,
    invoice_number: invoice.number || null,
    value: invoice.value,
  });
  if (error && error.code !== '23505') throw new Error(error.message);
  return !error;
}

interface Recipient {
  contactId: string | null;
  name: string;
  phone: string;
}

/** The contact of the contract; a customer created by hand at Asaas uses the phone kept there. */
async function findRecipient(db: SupabaseClient, plugin: ContractPluginRow, key: string, customer: string): Promise<Recipient> {
  const { data, error } = await db
    .from('contracts')
    .select('contact:contacts(id, name, phone)')
    .eq('account_id', plugin.account_id)
    .eq('asaas_customer_id', customer)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const contact = (data as unknown as { contact: { id: string; name: string | null; phone: string | null } | null } | null)?.contact;
  if (contact?.phone) return { contactId: contact.id, name: contact.name ?? '', phone: contact.phone };
  const person = await getCustomer(plugin.asaas_env, key, customer);
  return { contactId: contact?.id ?? null, name: contact?.name || person.name || '', phone: person.mobilePhone || person.phone || '' };
}

async function deliver(
  db: SupabaseClient,
  plugin: ContractPluginRow,
  invoice: AsaasInvoice,
  recipient: Recipient,
): Promise<string> {
  if (!toE164(recipient.phone)) throw new Error('cliente sem celular no CRM e no Asaas');
  const bytes = await downloadPdf(invoice.pdfUrl!);
  // Private copy: the customer gets a link that expires, the CRM opens it signed in.
  const path = buildMediaPath(plugin.account_id, `nota-fiscal-${invoice.id}.pdf`, null, MIRROR_FOLDER);
  const storage = db.storage.from(MIRROR_BUCKET);
  const { error } = await storage.upload(path, bytes, { contentType: 'application/pdf', cacheControl: '3600', upsert: true });
  if (error) throw new Error(`não foi possível guardar o PDF: ${error.message}`);
  const { data: signed, error: signError } = await storage.createSignedUrl(path, 3600);
  if (signError || !signed?.signedUrl) throw new Error('não foi possível preparar o PDF');
  const result = await sendApprovedTemplate(db, plugin.account_id, recipient.phone, recipient.name, {
    template: INVOICE_TEMPLATE.name,
    body: [recipient.name.trim().split(/\s+/)[0] || 'cliente', moneyInput(invoice.value) || '0,00'],
    document: {
      url: signed.signedUrl,
      filename: `Nota fiscal${invoice.number ? ` ${invoice.number}` : ''}.pdf`,
      savedUrl: `${PRIVATE_MEDIA_PROXY_PREFIX}${path}`,
    },
  });
  if (!result) throw new Error('modelo da mensagem não aprovado na Meta');
  // Delivered but not stored in the CRM: trying again would send it twice.
  if (!result.ok && !result.detail.startsWith('Mensagem enviada pela Meta')) throw new Error(result.detail);
  return result.detail;
}

/** Sends by WhatsApp each Asaas invoice authorized since the master turned this on. */
export async function sendInvoices(db: SupabaseClient, now = new Date()): Promise<number> {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return 0;
  const { data: plugins, error } = await db.from('contract_plugins').select('account_id').not('invoice_whatsapp_since', 'is', null);
  if (error) throw new Error(`contract_plugins: ${error.message}`);
  let sent = 0;
  let tries = 0;
  for (const { account_id: accountId } of plugins ?? []) {
    const plugin = await loadPlugin(db, accountId);
    const key = plugin ? asaasKey(plugin) : null;
    // Test invoices must never reach a real person.
    if (!plugin?.invoice_whatsapp_since || !key || plugin.asaas_env !== 'production') continue;
    const { data: template, error: templateError } = await db
      .from('message_templates')
      .select('id')
      .eq('account_id', accountId)
      .eq('name', INVOICE_TEMPLATE.name)
      .eq('language', 'pt_BR')
      .eq('status', 'APPROVED')
      .limit(1)
      .maybeSingle();
    if (templateError) throw new Error(templateError.message);
    if (!template) continue;

    const oldest = addDays(todayIso(now), -LOOKBACK_DAYS);
    const since = plugin.invoice_whatsapp_since > oldest ? plugin.invoice_whatsapp_since : oldest;
    const invoices = (await listAuthorizedInvoices(plugin.asaas_env, key, since)).filter((invoice) => invoice.pdfUrl);
    if (!invoices.length) continue;
    // Read by date, not by id list, so the address never gets too long.
    const { data: rows, error: rowsError } = await db
      .from('contract_invoice_sends')
      .select('invoice_id, status, attempts, updated_at')
      .eq('account_id', accountId)
      .gte('created_at', `${addDays(since, -1)}T00:00:00Z`)
      .limit(1000);
    if (rowsError) throw new Error(rowsError.message);
    const known = new Map(((rows ?? []) as SendRow[]).map((row) => [row.invoice_id, row]));

    for (const invoice of invoices) {
      if (tries >= MAX_PER_RUN) return sent;
      const previous = known.get(invoice.id);
      if (!shouldSend(previous, now.getTime()) || !(await claim(db, accountId, invoice, previous))) continue;
      tries++;
      const result: Record<string, unknown> = {};
      let name = '';
      try {
        const recipient = await findRecipient(db, plugin, key, invoice.customer);
        name = recipient.name;
        Object.assign(result, { contact_id: recipient.contactId, customer_name: name });
        Object.assign(result, { detail: await deliver(db, plugin, invoice, recipient), status: 'sent' });
        sent++;
      } catch (failure) {
        const detail = failure instanceof Error ? failure.message : 'erro';
        Object.assign(result, { detail, status: 'failed' });
        console.error('[contracts/invoices]', invoice.id, detail);
        if ((previous?.attempts ?? 0) + 1 >= MAX_ATTEMPTS) {
          await pushToOwner(db, plugin, {
            title: 'Nota fiscal não enviada',
            body: `${name || 'Cliente'}: ${detail}`,
            url: '/settings',
          });
        }
      }
      const { error: saveError } = await db
        .from('contract_invoice_sends')
        .update({ ...result, updated_at: new Date().toISOString() })
        .eq('account_id', accountId)
        .eq('invoice_id', invoice.id);
      // Stays "sending", which is never repeated: better than sending twice.
      if (saveError) console.error('[contracts/invoices] save:', invoice.id, saveError.message);
    }
  }
  return sent;
}
