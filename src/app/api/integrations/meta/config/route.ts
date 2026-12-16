import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { encrypt } from '@/lib/whatsapp/encryption';

const SOURCE_TYPES = ['elementor', 'meta_instant_form'] as const;
type SourceType = (typeof SOURCE_TYPES)[number];

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

function databaseError(error: { code?: string; message?: string }) {
  if (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204') {
    return NextResponse.json(
      { error: 'A estrutura do banco está desatualizada. Aplique as migrations 043_meta_integrations.sql e 044_meta_instant_form_connection.sql no Supabase.' },
      { status: 500 },
    );
  }
  if (error.code === '42P10') {
    return NextResponse.json(
      { error: 'A migration 043_meta_integrations.sql ainda não foi aplicada no Supabase.' },
      { status: 500 },
    );
  }
  return null;
}

function hasValidEncryptionKey() {
  return /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY ?? '');
}

function encryptionKeyLength() {
  return (process.env.ENCRYPTION_KEY ?? '').length;
}

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const { data, error } = await supabase
      .from('meta_integrations')
      .select(
        'id, pipeline_id, source_type, dataset_id, meta_page_id, api_version, is_active, last_tested_at, last_event_at, last_error, created_at, updated_at',
      )
      .eq('account_id', accountId)
      .order('source_type');

    if (error) throw error;
    return NextResponse.json({ integrations: data ?? [] });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return bad('Dados inválidos');

    const sourceType = body.source_type;
    if (!SOURCE_TYPES.includes(sourceType as SourceType)) {
      return bad('A origem precisa ser Elementor ou Formulário Instantâneo da Meta');
    }

    const pipelineId = typeof body.pipeline_id === 'string' ? body.pipeline_id : '';
    const datasetId = typeof body.dataset_id === 'string' ? body.dataset_id.trim() : '';
    const accessToken = typeof body.access_token === 'string' ? body.access_token.trim() : '';
    const pageId = typeof body.meta_page_id === 'string' ? body.meta_page_id.trim() : '';
    const pageAccessToken = typeof body.page_access_token === 'string' ? body.page_access_token.trim() : '';
    const apiVersion = typeof body.api_version === 'string' && body.api_version.trim()
      ? body.api_version.trim()
      : 'v25.0';

    if (!pipelineId || !datasetId) {
      return bad('Informe o funil e o ID do conjunto de dados');
    }
    if (sourceType === 'meta_instant_form' && !pageId) {
      return bad('Informe o ID da Página para usar os Formulários Instantâneos da Meta');
    }
    if ((accessToken || pageAccessToken) && !hasValidEncryptionKey()) {
      return NextResponse.json(
        { error: `A ENCRYPTION_KEY do ambiente de produção está ausente ou inválida (o servidor detectou ${encryptionKeyLength()} caracteres). Configure uma chave hexadecimal de 64 caracteres antes de salvar credenciais.` },
        { status: 500 },
      );
    }

    const { data: pipeline } = await supabase
      .from('pipelines')
      .select('id')
      .eq('id', pipelineId)
      .eq('account_id', accountId)
      .maybeSingle();
    if (!pipeline) return bad('Funil não encontrado nesta conta');

    const { data: existing, error: existingError } = await supabase
      .from('meta_integrations')
      .select('id, access_token_encrypted, page_access_token_encrypted')
      .eq('account_id', accountId)
      .eq('source_type', sourceType)
      .maybeSingle();
    if (existingError) {
      const response = databaseError(existingError);
      if (response) return response;
      throw existingError;
    }

    const encryptedToken = accessToken
      ? encrypt(accessToken)
      : existing?.access_token_encrypted;
    if (!encryptedToken) return bad('Informe o token de acesso na primeira configuração');
    const encryptedPageToken = pageAccessToken
      ? encrypt(pageAccessToken)
      : existing?.page_access_token_encrypted;
    if (sourceType === 'meta_instant_form' && !encryptedPageToken) {
      return bad('Informe o token da Página para usar os Formulários Instantâneos da Meta');
    }

    const { data, error } = await supabase
      .from('meta_integrations')
      .upsert(
        {
          account_id: accountId,
          pipeline_id: pipelineId,
          source_type: sourceType,
          dataset_id: datasetId,
          access_token_encrypted: encryptedToken,
          meta_page_id: sourceType === 'meta_instant_form' ? pageId : null,
          page_access_token_encrypted: sourceType === 'meta_instant_form' ? encryptedPageToken : null,
          api_version: apiVersion,
          schedule_stage_id: null,
          purchase_stage_id: null,
          is_active: true,
          last_error: null,
          created_by: existing ? undefined : userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'account_id,source_type' },
      )
      .select(
        'id, pipeline_id, source_type, dataset_id, meta_page_id, api_version, is_active, last_tested_at, last_event_at, last_error, created_at, updated_at',
      )
      .single();

    if (error) {
      const response = databaseError(error);
      if (response) return response;
      throw error;
    }
    if (!data) throw new Error('Não foi possível salvar a integração com a Meta');
    return NextResponse.json({ integration: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
