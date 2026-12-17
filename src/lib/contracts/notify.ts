import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSenderPassword } from '@/lib/email-senders/encryption';
import { sendEmailThroughSender } from '@/lib/email-senders/smtp';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import { sendMessageToConversation } from '@/lib/whatsapp/send-message';
import { sendPush } from '@/lib/push/send';
import { extractVariableIndices } from '@/lib/whatsapp/template-validators';
import { contractMessageText, type ContractMessage } from './messages';
import type { ContractPluginRow } from './plugin';

export interface SendOutcome {
  ok: boolean;
  detail: string;
  /** Saved message, to follow its delivery. */
  messageId?: string;
}

export function toE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  return digits ? `+${digits.length <= 11 ? `55${digits}` : digits}` : null;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Simple branded e-mail: paragraphs plus one button. */
export function emailHtml(input: { title: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string; footer?: string }): string {
  const body = input.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#33363d">${escapeHtml(p)}</p>`).join('');
  const button = input.buttonUrl
    ? `<p style="margin:22px 0"><a href="${escapeHtml(input.buttonUrl)}" style="display:inline-block;background:#e20b7f;color:#fff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:10px;font-size:15px">${escapeHtml(input.buttonLabel ?? 'Abrir')}</a></p><p style="margin:0 0 14px;font-size:12px;color:#8a8f98">Se o botão não abrir, copie este endereço: ${escapeHtml(input.buttonUrl)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif"><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px"><table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px"><tr><td style="padding:30px 30px 10px"><p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.12em;color:#e20b7f">MALYBO</p><h1 style="margin:0 0 18px;font-size:21px;color:#16181d">${escapeHtml(input.title)}</h1>${body}${button}${input.footer ? `<p style="margin:18px 0 0;font-size:12px;color:#8a8f98">${escapeHtml(input.footer)}</p>` : ''}</td></tr><tr><td style="padding:0 30px 26px"></td></tr></table></td></tr></table></body></html>`;
}

export async function sendContractEmail(
  db: SupabaseClient,
  plugin: ContractPluginRow,
  message: { to: string; subject: string; html: string; text: string },
): Promise<SendOutcome> {
  let query = db
    .from('email_sender_connections')
    .select('id, from_email, from_name, smtp_host, smtp_port, smtp_username, smtp_secure, encrypted_password')
    .eq('account_id', plugin.account_id);
  if (plugin.email_sender_id) query = query.eq('id', plugin.email_sender_id);
  const { data: sender } = await query.order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (!sender) return { ok: false, detail: 'nenhum remetente de e-mail cadastrado' };
  try {
    await sendEmailThroughSender(sender, decryptSenderPassword(sender.encrypted_password), {
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    return { ok: true, detail: `e-mail enviado para ${message.to}` };
  } catch (error) {
    return { ok: false, detail: `e-mail falhou: ${error instanceof Error ? error.message : 'erro'}` };
  }
}

/** Meta only delivers messages without a template 24h after the person wrote. */
async function wroteInLastDay(db: SupabaseClient, conversationId: string): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
    .limit(1);
  if (error) throw new Error(error.message);
  return !!data?.length;
}

export async function sendContractWhatsApp(
  db: SupabaseClient,
  accountId: string,
  phone: string,
  name: string,
  message: ContractMessage & { personName: string; link: string },
): Promise<SendOutcome> {
  const e164 = toE164(phone);
  if (!e164) return { ok: false, detail: 'sem WhatsApp' };
  try {
    const { data: template } = await db
      .from('message_templates')
      .select('*')
      .eq('account_id', accountId)
      .eq('name', message.template)
      .eq('language', 'pt_BR')
      .eq('status', 'APPROVED')
      .maybeSingle();
    const useTemplate = !!template && extractVariableIndices(template.body_text ?? '').length === 1;
    const { conversationId } = await resolveConversationByPhone(db, accountId, e164, name);
    if (!useTemplate && !(await wroteInLastDay(db, conversationId))) {
      return { ok: false, detail: `WhatsApp não enviado: o modelo está em análise na Meta e ${e164} não escreveu nas últimas 24h` };
    }
    const { messageId } = await sendMessageToConversation(db, accountId, {
      conversationId,
      automated: true,
      ...(useTemplate
        ? {
            messageType: 'template',
            templateName: message.template,
            templateLanguage: 'pt_BR',
            // The button's address is fixed at Meta; only its last part varies.
            templateMessageParams: {
              body: [message.personName],
              buttonParams: { 0: message.link.split('/').pop() ?? '' },
            },
          }
        : {
            messageType: 'text',
            contentText: contractMessageText(message, message.personName, message.link),
            linkButton: {
              body: message.body.replace('{{1}}', () => message.personName),
              label: message.button,
              url: message.link,
            },
          }),
    });
    return { ok: true, detail: `WhatsApp enviado para ${e164}${useTemplate ? '' : ' (sem modelo aprovado: só chega dentro das 24h)'}`, messageId };
  } catch (error) {
    return { ok: false, detail: `WhatsApp não enviado: ${error instanceof Error ? error.message : 'erro'}` };
  }
}

/**
 * Sends a template, or nothing (null) while Meta has not approved it or when
 * `claim` says somebody already sent it.
 */
export async function sendApprovedTemplate(
  db: SupabaseClient,
  accountId: string,
  phone: string,
  name: string,
  message: {
    template: string;
    body: string[];
    /** Last part of the first button's address. */
    button?: string;
    /** File of a template with a document header. `url` goes to Meta; `savedUrl` stays in the conversation. */
    document?: { url: string; filename: string; savedUrl: string };
    claim?: () => Promise<boolean>;
  },
): Promise<SendOutcome | null> {
  const e164 = toE164(phone);
  if (!e164) return null;
  const { data: template } = await db
    .from('message_templates')
    .select('id')
    .eq('account_id', accountId)
    .eq('name', message.template)
    .eq('language', 'pt_BR')
    .eq('status', 'APPROVED')
    .maybeSingle();
  if (!template || (message.claim && !(await message.claim()))) return null;
  try {
    const { conversationId } = await resolveConversationByPhone(db, accountId, e164, name);
    const { messageId } = await sendMessageToConversation(db, accountId, {
      conversationId,
      automated: true,
      messageType: 'template',
      templateName: message.template,
      templateLanguage: 'pt_BR',
      ...(message.document ? { mediaUrl: message.document.savedUrl } : {}),
      templateMessageParams: {
        body: message.body,
        ...(message.document
          ? { headerMediaUrl: message.document.url, headerMediaFilename: message.document.filename }
          : {}),
        ...(message.button ? { buttonParams: { 0: message.button } } : {}),
      },
    });
    return { ok: true, detail: `WhatsApp enviado para ${e164}`, messageId };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'erro' };
  }
}

export async function pushToOwner(
  db: SupabaseClient,
  plugin: ContractPluginRow,
  payload: { title: string; body: string; url: string },
): Promise<void> {
  if (!plugin.owner_user_id) return;
  try {
    await sendPush(db, { accountId: plugin.account_id, userId: plugin.owner_user_id }, { ...payload, tag: 'contract' });
  } catch {
    // Push is a bonus; never block the flow.
  }
}
