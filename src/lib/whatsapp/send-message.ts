// ============================================================
// Outbound message send — the core that both the dashboard's
// `/api/whatsapp/send` route and the public `/api/v1/messages`
// endpoint call.
//
// Given a conversation and message params, this:
//   1. validates the params for the message type,
//   2. loads the conversation + contact + WhatsApp config,
//   3. sends to Meta (with phone-variant retry + contact auto-fix),
//   4. persists the message + updates the conversation,
//   5. pauses any active Flow run for the contact (agent stepped in).
//
// It is transport-agnostic: it takes a `SupabaseClient` and an
// `accountId` and throws `SendMessageError` on failure. The callers
// own auth, rate-limiting, body parsing, and mapping the error to
// their respective response shapes (internal `{ error }` vs the v1
// envelope). Behaviour is identical to the original inline route —
// this is a straight extraction so the public endpoint can reuse it
// without duplicating ~250 lines of Meta plumbing.
// ============================================================

import { pauseAutomationForAgent } from '@/lib/conversations/automation';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  sendTextMessage,
  sendTemplateMessage,
  sendMediaMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  sendLinkButton,
  type LinkButton,
  type MediaKind,
} from '@/lib/whatsapp/meta-api';
import {
  validateInteractivePayload,
  interactivePayloadPreviewText,
  type InteractiveMessagePayload,
} from '@/lib/whatsapp/interactive';
import { decrypt, encrypt, isLegacyFormat } from '@/lib/whatsapp/encryption';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { InstagramSendError, sendInstagramMessage } from '@/lib/instagram/send';
import { onAgentReplied } from '@/lib/automations/lead-silence';
import {
  sanitizePhoneForMeta,
  isValidE164,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils';
import type { MessageTemplate } from '@/types';
import {
  resolveTemplateRow,
  templateBodyParams,
  templateContentText,
} from '@/lib/whatsapp/template-body';

export const MEDIA_KINDS = ['image', 'video', 'document', 'audio'] as const;
export const VALID_MESSAGE_TYPES = [
  'text',
  'template',
  'interactive',
  ...MEDIA_KINDS,
] as const;

/**
 * Typed failure with a machine `code` and a suggested HTTP `status`.
 * Callers map it to their own response shape (`toErrorResponse` for
 * the dashboard route, the v1 envelope for the public endpoint).
 */
export class SendMessageError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'SendMessageError';
    this.code = code;
    this.status = status;
  }
}

export interface SendMessageParams {
  conversationId: string;
  /** Set only by the authenticated dashboard composer, not the public API or automations. */
  crmAgentUserId?: string;
  /** Internal automated send; does not pause a running flow. */
  automated?: boolean;
  /** Account-scoped template already validated by an internal caller. */
  resolvedTemplate?: MessageTemplate;
  messageType: string;
  contentText?: string | null;
  /** Text only: the customer gets a button instead of the raw link; the CRM keeps contentText. */
  linkButton?: LinkButton;
  mediaUrl?: string | null;
  filename?: string | null;
  templateName?: string | null;
  templateLanguage?: string | null;
  /** Legacy positional body params (only used if messageParams.body unset). */
  templateParams?: string[];
  /** Structured template params (header/body/buttons). */
  templateMessageParams?: unknown;
  /** Structured payload for `messageType === 'interactive'`. */
  interactivePayload?: InteractiveMessagePayload | null;
  replyToMessageId?: string | null;
}

export interface SendMessageResult {
  /** Our `messages.id` (the persisted row). */
  messageId: string;
  /** Meta's `wamid` for the delivered message. */
  whatsappMessageId: string;
  stageMoveWarning?: string;
}

/**
 * Send a message in an existing conversation and persist it.
 *
 * `db` may be an RLS-scoped user client (dashboard) or the service-
 * role client (public API) — every query is filtered by `accountId`
 * either way, so tenancy holds regardless of which client is passed.
 */
/**
 * Validate the message-shape params (type, required content, caption
 * cap) independently of any DB state, throwing `SendMessageError` on a
 * bad payload. Exported so a caller can reject a malformed request
 * *before* it finds-or-creates a contact/conversation — otherwise an
 * invalid payload leaves an orphan empty conversation behind. The send
 * core calls this too, so validation can't be skipped.
 */
export function validateSendMessageParams(params: {
  messageType: string;
  contentText?: string | null;
  mediaUrl?: string | null;
  templateName?: string | null;
  interactivePayload?: InteractiveMessagePayload | null;
}): void {
  const { messageType, contentText, mediaUrl, templateName, interactivePayload } =
    params;

  if (!messageType) {
    throw new SendMessageError('bad_request', 'Informe o tipo da mensagem', 400);
  }

  const isMediaKind = (MEDIA_KINDS as readonly string[]).includes(messageType);

  if (!(VALID_MESSAGE_TYPES as readonly string[]).includes(messageType)) {
    throw new SendMessageError(
      'bad_request',
      `Tipo de mensagem não compatível: "${messageType}"`,
      400
    );
  }

  if (messageType === 'text' && !contentText) {
    throw new SendMessageError(
      'bad_request',
      'Escreva o texto da mensagem',
      400
    );
  }

  if (messageType === 'template' && !templateName) {
    throw new SendMessageError(
      'bad_request',
      'Escolha o modelo da mensagem',
      400
    );
  }

  // Interactive: validate the full structured payload against Meta's
  // limits up front so a bad payload 400s before we touch Meta.
  if (messageType === 'interactive') {
    const result = validateInteractivePayload(interactivePayload);
    if (!result.ok) {
      throw new SendMessageError('bad_request', result.error, 400);
    }
  }

  if (isMediaKind && !mediaUrl) {
    throw new SendMessageError(
      'bad_request',
      `Envie o arquivo da mensagem (${messageType})`,
      400
    );
  }

  // Meta caps media captions at 1024 chars (audio carries none).
  if (
    isMediaKind &&
    messageType !== 'audio' &&
    typeof contentText === 'string' &&
    contentText.length > 1024
  ) {
    throw new SendMessageError(
      'bad_request',
      'A legenda passa do limite de 1024 caracteres',
      400
    );
  }
}

export async function sendMessageToConversation(
  db: SupabaseClient,
  accountId: string,
  params: SendMessageParams
): Promise<SendMessageResult> {
  const {
    conversationId,
    crmAgentUserId,
    automated,
    resolvedTemplate,
    messageType,
    contentText,
    linkButton,
    mediaUrl,
    filename,
    templateName,
    templateLanguage,
    templateParams,
    templateMessageParams,
    interactivePayload,
    replyToMessageId,
  } = params;

  if (!conversationId) {
    throw new SendMessageError(
      'bad_request',
      'Informe a conversa',
      400
    );
  }

  validateSendMessageParams({
    messageType,
    contentText,
    mediaUrl,
    templateName,
    interactivePayload,
  });

  const isMediaKind = (MEDIA_KINDS as readonly string[]).includes(messageType);

  // Conversation + contact, account-scoped.
  const { data: conversation, error: convError } = await db
    .from('conversations')
    .select('*, contact:contacts(*)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .single();

  if (convError || !conversation) {
    throw new SendMessageError('not_found', 'Conversa não encontrada', 404);
  }

  const contact = conversation.contact;
  if (conversation.channel === 'instagram' && contact) {
    return sendOnInstagram(db, accountId, params, contact.id);
  }
  if (!contact?.phone) {
    throw new SendMessageError(
      'bad_request',
      'O telefone do contato não foi encontrado',
      400
    );
  }

  const sanitizedPhone = sanitizePhoneForMeta(contact.phone);
  if (!isValidE164(sanitizedPhone)) {
    throw new SendMessageError(
      'bad_request',
      'Formato de telefone inválido',
      400
    );
  }

  // WhatsApp config, account-scoped.
  const { data: config, error: configError } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .single();

  if (configError || !config) {
    throw new SendMessageError(
      'whatsapp_not_configured',
      'O WhatsApp não está configurado. Conecte o WhatsApp primeiro.',
      400
    );
  }

  const accessToken = decrypt(config.access_token);

  // Self-heal legacy CBC ciphertexts. Fire-and-forget; idempotent.
  if (isLegacyFormat(config.access_token)) {
    void db
      .from('whatsapp_config')
      .update({ access_token: encrypt(accessToken) })
      .eq('id', config.id)
      .then(({ error }: { error: { message: string } | null }) => {
        if (error) {
          console.warn(
            '[send-message] access_token GCM upgrade failed:',
            error.message
          );
        }
      });
  }

  // Resolve the reply target to its Meta message_id. The parent must
  // belong to this same conversation — otherwise a caller could quote
  // messages they can't see by guessing UUIDs.
  let contextMessageId: string | undefined;
  if (replyToMessageId) {
    const { data: parent, error: parentError } = await db
      .from('messages')
      .select('message_id, conversation_id')
      .eq('id', replyToMessageId)
      .eq('conversation_id', conversationId)
      .maybeSingle();

    if (parentError || !parent) {
      throw new SendMessageError(
        'bad_request',
        'A mensagem respondida não foi encontrada nesta conversa',
        400
      );
    }
    if (!parent.message_id) {
      console.warn(
        '[send-message] reply target has no Meta message_id; sending without context'
      );
    } else {
      contextMessageId = parent.message_id;
    }
  }

  // Template row — needed for the send-builder's header + button
  // components AND for the body we persist. The lookup tolerates the
  // en / en_US split so a caller that omits the language still resolves
  // a row (see resolveTemplateRow).
  let templateRow: MessageTemplate | null = null;
  let sendLanguage = templateLanguage || 'en_US';
  if (messageType === 'template' && templateName) {
    const resolved = resolvedTemplate ? {
      row: resolvedTemplate,
      malformed: false,
      language: templateLanguage || resolvedTemplate.language || 'en_US',
    } : await resolveTemplateRow(
      db,
      accountId,
      templateName,
      templateLanguage
    );
    if (resolved.malformed) {
      throw new SendMessageError(
        'template_malformed',
        'O modelo salvo no CRM está com erro. Use "Sincronizar da Meta" em Configurações.',
        500
      );
    }
    templateRow = resolved.row;
    sendLanguage = resolved.language;
  }

  const attempt = async (phone: string): Promise<string> => {
    if (messageType === 'template') {
      const result = await sendTemplateMessage({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: phone,
        templateName: templateName!,
        language: sendLanguage,
        template: templateRow ?? undefined,
        messageParams: templateMessageParams ?? undefined,
        params: templateParams || [],
        contextMessageId,
      });
      return result.messageId;
    }
    if (isMediaKind) {
      const result = await sendMediaMessage({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: phone,
        kind: messageType as MediaKind,
        link: mediaUrl!,
        caption: contentText || undefined,
        filename: filename || undefined,
        contextMessageId,
      });
      return result.messageId;
    }
    if (messageType === 'interactive') {
      const p = interactivePayload!;
      if (p.kind === 'buttons') {
        const result = await sendInteractiveButtons({
          phoneNumberId: config.phone_number_id,
          accessToken,
          to: phone,
          bodyText: p.body,
          headerText: p.header || undefined,
          footerText: p.footer || undefined,
          buttons: p.buttons,
          contextMessageId,
        });
        return result.messageId;
      }
      const result = await sendInteractiveList({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: phone,
        bodyText: p.body,
        buttonLabel: p.button_label,
        headerText: p.header || undefined,
        footerText: p.footer || undefined,
        sections: p.sections,
        contextMessageId,
      });
      return result.messageId;
    }
    if (linkButton) {
      const result = await sendLinkButton({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: phone,
        button: linkButton,
        contextMessageId,
      });
      return result.messageId;
    }
    const result = await sendTextMessage({
      phoneNumberId: config.phone_number_id,
      accessToken,
      to: phone,
      text: contentText!,
      contextMessageId,
    });
    return result.messageId;
  };

  // Send via Meta — retry across phone-number variants if Meta rejects
  // with "recipient not in allowed list"; persist a working variant
  // back to the contact so the next send goes straight through.
  let waMessageId = '';
  let workingPhone = sanitizedPhone;
  try {
    const variants = phoneVariants(sanitizedPhone);
    let lastError: unknown = null;

    for (const variant of variants) {
      try {
        waMessageId = await attempt(variant);
        workingPhone = variant;
        lastError = null;
        break;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!isRecipientNotAllowedError(message)) {
          throw err;
        }
        lastError = err;
        console.warn(
          `[send-message] variant "${variant}" rejected by Meta, trying next…`
        );
      }
    }

    if (lastError) throw lastError;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido da Meta';
    console.error('[send-message] Meta send failed for all variants:', message);
    throw new SendMessageError('meta_error', `Erro da Meta: ${message}`, 502);
  }

  if (workingPhone !== sanitizedPhone) {
    console.log(
      `[send-message] Auto-corrected contact phone: ${sanitizedPhone} → ${workingPhone}`
    );
    await db
      .from('contacts')
      .update({ phone: workingPhone })
      .eq('id', contact.id);
  }

  // Persist the sent message. Field names MUST match the messages
  // schema (see 001_initial_schema.sql).
  // Interactive messages persist the body as content_text (so the
  // conversation-list preview reads sensibly) plus the full structured
  // payload so the thread can re-render the buttons / rows.
  //
  // Templates persist the *substituted* body. The composer pre-renders
  // and posts it as contentText; every other caller (the public API,
  // most importantly) sends none, and storing null there left the
  // Inbox rendering an empty bubble — issue #483.
  const persistedText =
    messageType === 'interactive'
      ? interactivePayload!.body
      : messageType === 'template'
        ? templateContentText(
            templateRow,
            templateBodyParams(templateParams, templateMessageParams),
            contentText
          )
        : (contentText ?? null);

  const { data: messageRecord, error: msgError } = await db
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_type: automated ? 'bot' : 'agent',
      content_type: messageType,
      content_text: persistedText,
      media_url: mediaUrl || null,
      template_name: templateName || null,
      interactive_payload:
        messageType === 'interactive' ? interactivePayload : null,
      message_id: waMessageId,
      status: 'sent',
      reply_to_message_id: replyToMessageId || null,
    })
    .select()
    .single();

  if (msgError) {
    console.error('[send-message] error inserting sent message:', msgError);
    throw new SendMessageError(
      'db_error',
      `Mensagem enviada pela Meta, mas não salva no CRM: ${msgError.message}`,
      500
    );
  }

  const lastMessageText =
    messageType === 'interactive'
      ? interactivePayloadPreviewText(interactivePayload!)
      : persistedText || `[${messageType}]`;

  await db
    .from('conversations')
    .update({
      last_message_text: lastMessageText,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId);

  if (!automated) {
    try {
      await onAgentReplied(db, accountId, contact.id, crmAgentUserId);
    } catch (error) {
      console.error('[lead-silence] agent reply failed:', error);
    }
  }

  // A person answering is the strongest "human is here" signal. Sends from
  // other systems through the public API only end the pending question.
  if (!automated) {
    if (crmAgentUserId) {
      await pauseAutomationForAgent(supabaseAdmin(), accountId, conversationId);
    } else {
      try {
        const { error: endError } = await supabaseAdmin().rpc(
          'end_prompting_flow_runs',
          { p_account_id: accountId, p_contact_id: contact.id }
        );
        if (endError) {
          console.error('[flows] end-on-api-send failed:', endError.message);
        }
      } catch (err) {
        console.error('[flows] end-on-api-send threw:', err);
      }
    }
  }

  let stageMoveWarning: string | undefined
  if (crmAgentUserId) {
    try {
      const { error } = await supabaseAdmin().rpc('automation_move_deal_on_crm_reply', {
        p_account_id: accountId,
        p_conversation_id: conversationId,
        p_actor_user_id: crmAgentUserId,
      })
      if (error) {
        stageMoveWarning = error.message
        console.error('[send-message] CRM reply pipeline move failed:', error.message)
      }
    } catch (error) {
      stageMoveWarning = error instanceof Error ? error.message : String(error)
      console.error('[send-message] CRM reply pipeline move failed:', error)
    }
  }

  return { messageId: messageRecord.id, whatsappMessageId: waMessageId, stageMoveWarning };
}

/** The Instagram side of the core: same checks, saving and hand-over. */
async function sendOnInstagram(
  db: SupabaseClient,
  accountId: string,
  params: SendMessageParams,
  contactId: string
): Promise<SendMessageResult> {
  const { conversationId, crmAgentUserId, automated, messageType, mediaUrl, replyToMessageId } = params;
  const contentText = params.contentText ?? null;

  let replyToMid: string | undefined;
  if (replyToMessageId) {
    const { data: parent, error } = await db
      .from('messages')
      .select('message_id')
      .eq('id', replyToMessageId)
      .eq('conversation_id', conversationId)
      .maybeSingle();
    if (error || !parent) {
      throw new SendMessageError('bad_request', 'A mensagem respondida não foi encontrada nesta conversa', 400);
    }
    replyToMid = parent.message_id?.split('#')[0];
  }

  let mid: string;
  try {
    mid = await sendInstagramMessage(accountId, contactId, { messageType, contentText, mediaUrl, replyToMid });
  } catch (err) {
    if (err instanceof InstagramSendError) throw new SendMessageError(err.code, err.message, err.status);
    throw err;
  }

  // Instagram also reports what the CRM sent. If that notice came first, this
  // takes its place instead of failing as a duplicate.
  const admin = supabaseAdmin();
  const { data: saved, error: saveError } = await admin
    .from('messages')
    .upsert(
      {
        conversation_id: conversationId,
        sender_type: automated ? 'bot' : 'agent',
        sent_from_phone: false,
        content_type: messageType,
        content_text: contentText,
        media_url: mediaUrl || null,
        message_id: mid,
        status: 'sent',
        reply_to_message_id: replyToMessageId || null,
      },
      { onConflict: 'conversation_id,message_id' }
    )
    .select('id')
    .single();
  if (saveError) {
    console.error('[send-message] Instagram message sent but not saved:', saveError.message);
    throw new SendMessageError('db_error', 'Mensagem enviada pelo Instagram, mas não salva no CRM.', 500);
  }

  const now = new Date().toISOString();
  await admin
    .from('conversations')
    .update({ last_message_text: contentText || `[${messageType}]`, last_message_at: now, updated_at: now })
    .eq('id', conversationId)
    .eq('account_id', accountId);

  let stageMoveWarning: string | undefined;
  if (crmAgentUserId) {
    await pauseAutomationForAgent(admin, accountId, conversationId);
    const { error } = await admin.rpc('automation_move_deal_on_crm_reply', {
      p_account_id: accountId,
      p_conversation_id: conversationId,
      p_actor_user_id: crmAgentUserId,
    });
    if (error) {
      stageMoveWarning = error.message;
      console.error('[send-message] CRM reply pipeline move failed:', error.message);
    }
  }
  return { messageId: saved.id, whatsappMessageId: mid, stageMoveWarning };
}
