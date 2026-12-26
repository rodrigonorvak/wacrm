import type { SupabaseClient } from '@supabase/supabase-js';
import { InstagramSendError, sendInstagramReaction } from '@/lib/instagram/send';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { sendReactionMessage } from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import { sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

/**
 * POST /api/whatsapp/react
 *
 * Body: { message_id: <internal UUID>, emoji: <single emoji or "" to remove> }
 *
 * Sends the reaction to Meta and mirrors it into `message_reactions`
 * (delete on empty emoji). Customer-side reactions are handled by the
 * webhook — this route only writes `actor_type = 'agent'` rows.
 */
export async function POST(request: Request) {
  try {
    // Reacting is a write operation (`canSendMessages`), and it pushes the
    // reaction to Meta before mirroring it locally — so, as on /send, a
    // missing role check let a read-only viewer put a visible reaction on
    // the customer's message even though RLS blocked the local mirror.
    const { supabase, accountId, userId } = await requireRole('agent');

    const limit = checkRateLimit(`react:${userId}`, RATE_LIMITS.react);
    if (!limit.success) {
      return rateLimitResponse(limit);
    }

    const body = await request.json();
    const { message_id, emoji } = body as {
      message_id?: string;
      emoji?: string;
    };

    if (!message_id || typeof emoji !== 'string') {
      return NextResponse.json(
        { error: 'Informe a mensagem e o emoji' },
        { status: 400 },
      );
    }

    // Resolve target message + its conversation; verify ownership.
    const { data: targetMessage, error: msgError } = await supabase
      .from('messages')
      .select('id, message_id, conversation_id')
      .eq('id', message_id)
      .maybeSingle();

    if (msgError || !targetMessage) {
      return NextResponse.json({ error: 'Mensagem não encontrada' }, { status: 404 });
    }

    if (!targetMessage.message_id) {
      // No Meta ID yet — usually a sending/failed agent message. We can't
      // tell Meta to react to a message it never received.
      return NextResponse.json(
        { error: 'Não é possível reagir a uma mensagem que não foi enviada' },
        { status: 400 },
      );
    }

    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .select('id, account_id, contact_id, channel, contact:contacts(phone)')
      .eq('id', targetMessage.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (convError || !conversation) {
      return NextResponse.json(
        { error: 'Conversa não encontrada' },
        { status: 404 },
      );
    }

    const onInstagram = conversation.channel === 'instagram';
    if (onInstagram) {
      try {
        await sendInstagramReaction(accountId, conversation.contact_id, targetMessage.message_id, emoji);
      } catch (err) {
        if (err instanceof InstagramSendError) {
          return NextResponse.json({ error: err.message }, { status: err.status });
        }
        throw err;
      }
      return await saveReaction(supabase, targetMessage, userId, emoji, 'Instagram');
    }

    const contact = Array.isArray(conversation.contact)
      ? conversation.contact[0]
      : conversation.contact;
    if (!contact?.phone) {
      return NextResponse.json(
        { error: 'O telefone do contato não foi encontrado' },
        { status: 400 },
      );
    }

    // WhatsApp config + access token. Account-scoped post-multi-user.
    const { data: config, error: configError } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .single();

    if (configError || !config) {
      return NextResponse.json(
        { error: 'O WhatsApp não está configurado.' },
        { status: 400 },
      );
    }

    const accessToken = decrypt(config.access_token);
    const sanitizedPhone = sanitizePhoneForMeta(contact.phone);

    try {
      await sendReactionMessage({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: sanitizedPhone,
        targetMessageId: targetMessage.message_id,
        emoji,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erro desconhecido da Meta';
      console.error('[whatsapp/react] Meta send failed:', message);
      return NextResponse.json(
        { error: `Erro da Meta: ${message}` },
        { status: 502 },
      );
    }

    return await saveReaction(supabase, targetMessage, userId, emoji, 'WhatsApp');
  } catch (error) {
    // requireRole throws Unauthorized/Forbidden; toErrorResponse maps
    // those to 401/403 and collapses anything else to a generic 500.
    console.error('Error in WhatsApp react POST:', error);
    return toErrorResponse(error);
  }
}

/** Mirrors the reaction into the CRM. Empty emoji = removal. */
async function saveReaction(
  supabase: SupabaseClient,
  targetMessage: { id: string; conversation_id: string },
  userId: string,
  emoji: string,
  channel: string,
) {
  if (emoji === '') {
    const { error: delError } = await supabase
      .from('message_reactions')
      .delete()
      .eq('message_id', targetMessage.id)
      .eq('actor_type', 'agent')
      .eq('actor_id', userId);

    if (delError) {
      console.error('[whatsapp/react] DB delete failed:', delError.message);
      return NextResponse.json(
        { error: `A reação foi removida no ${channel}, mas não foi atualizada no CRM` },
        { status: 500 },
      );
    }
  } else {
    // Upsert. The unique constraint (message_id, actor_type, actor_id)
    // lets us swap emoji in a single statement.
    const { error: upsertError } = await supabase.from('message_reactions').upsert(
      {
        message_id: targetMessage.id,
        conversation_id: targetMessage.conversation_id,
        actor_type: 'agent',
        actor_id: userId,
        emoji,
      },
      { onConflict: 'message_id,actor_type,actor_id' },
    );

    if (upsertError) {
      console.error('[whatsapp/react] DB upsert failed:', upsertError.message);
      return NextResponse.json(
        { error: `A reação foi enviada ao ${channel}, mas não foi salva no CRM` },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ success: true });
}
