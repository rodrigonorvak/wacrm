import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { INVOICE_TEMPLATE } from '@/lib/contracts/invoices';
import { contractPdf } from '@/lib/contracts/pdf';
import { requireMaster } from '@/lib/contracts/plugin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { decrypt } from '@/lib/whatsapp/encryption';
import { submitMessageTemplate, uploadResumableMedia } from '@/lib/whatsapp/meta-api';
import { buildMetaTemplatePayload } from '@/lib/whatsapp/template-components';
import { getImageUploadAppId } from '@/lib/whatsapp/template-header-handle';
import { normalizeStatus } from '@/lib/whatsapp/template-status-normalize';
import type { TemplatePayload } from '@/lib/whatsapp/template-validators';

/** Sends the invoice message (with a sample PDF) to Meta's review. */
export async function POST() {
  try {
    const ctx = await requireMaster();
    const db = supabaseAdmin();
    const { data: existing, error: existingError } = await db
      .from('message_templates')
      .select('status')
      .eq('account_id', ctx.accountId)
      .eq('name', INVOICE_TEMPLATE.name)
      .eq('language', 'pt_BR')
      .in('status', ['PENDING', 'APPROVED', 'IN_APPEAL'])
      .limit(1);
    if (existingError) throw new Error(existingError.message);
    if (existing?.length) return NextResponse.json({ error: 'Esta mensagem já foi enviada à Meta.' }, { status: 409 });
    const { data: config, error: configError } = await db
      .from('whatsapp_config')
      .select('waba_id, access_token, connection_type, platform_app_id')
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (configError) throw new Error(configError.message);
    if (!config?.waba_id) return NextResponse.json({ error: 'Conecte o WhatsApp primeiro.' }, { status: 400 });

    const payload: TemplatePayload = {
      name: INVOICE_TEMPLATE.name,
      category: 'Utility',
      language: 'pt_BR',
      header_type: 'document',
      body_text: INVOICE_TEMPLATE.body,
      sample_values: { body: INVOICE_TEMPLATE.sample },
    };
    let metaId: string;
    let status: string;
    try {
      const accessToken = decrypt(config.access_token);
      const { handle } = await uploadResumableMedia({
        appId: await getImageUploadAppId(config.connection_type === 'embedded' ? config.platform_app_id : null),
        accessToken,
        fileName: 'nota-fiscal-exemplo.pdf',
        mimeType: 'application/pdf',
        bytes: await contractPdf('Nota fiscal de serviço', 'Documento de exemplo. Valor: R$ 1.500,00.'),
      });
      payload.header_handle = handle;
      const meta = await submitMessageTemplate({
        wabaId: config.waba_id,
        accessToken,
        payload: buildMetaTemplatePayload(payload),
      });
      metaId = meta.id;
      status = normalizeStatus(meta.status);
    } catch (error) {
      return NextResponse.json(
        { error: `A Meta não aceitou: ${error instanceof Error ? error.message : 'erro'}` },
        { status: 502 },
      );
    }
    const { error } = await db.from('message_templates').upsert(
      {
        ...payload,
        account_id: ctx.accountId,
        user_id: ctx.userId,
        status,
        meta_template_id: metaId,
        submission_error: null,
        rejection_reason: null,
        last_submitted_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,name,language' },
    );
    if (error) {
      console.error('[contracts/invoice-template] save:', error.message);
      return NextResponse.json(
        { error: 'Enviado à Meta, mas não salvo no CRM. Use "Sincronizar da Meta" nos modelos.' },
        { status: 500 },
      );
    }
    return NextResponse.json({ status });
  } catch (error) {
    return toErrorResponse(error);
  }
}
