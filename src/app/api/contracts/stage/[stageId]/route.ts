import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { requireMaster } from '@/lib/contracts/plugin';

/** Switch "Ativar automação de contrato" on a stage (master only). */
export async function PATCH(request: Request, { params }: { params: Promise<{ stageId: string }> }) {
  try {
    const ctx = await requireMaster();
    const { stageId } = await params;
    const body = (await request.json().catch(() => ({}))) as { enabled?: unknown };
    if (typeof body.enabled !== 'boolean') return NextResponse.json({ error: 'enabled obrigatório' }, { status: 400 });
    const db = supabaseAdmin();
    const { data: stage } = await db
      .from('pipeline_stages')
      .select('id, pipeline:pipelines!inner(account_id)')
      .eq('id', stageId)
      .maybeSingle();
    const pipeline = (Array.isArray(stage?.pipeline) ? stage?.pipeline[0] : stage?.pipeline) as { account_id?: string } | undefined;
    if (!stage || pipeline?.account_id !== ctx.accountId) {
      return NextResponse.json({ error: 'Etapa não encontrada' }, { status: 404 });
    }
    const { error } = await db.from('pipeline_stages').update({ contract_automation: body.enabled }).eq('id', stageId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
