import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { listModels, MODEL_COLUMNS, parseModel } from '@/lib/contracts/models';
import { requireMaster } from '@/lib/contracts/plugin';

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const ctx = await requireMaster();
    const { id } = await params;
    const { model, error } = parseModel(await request.json().catch(() => ({})));
    if (!model) return NextResponse.json({ error }, { status: 400 });
    const { data, error: dbError } = await supabaseAdmin()
      .from('contract_models')
      .update({ ...model, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(MODEL_COLUMNS)
      .maybeSingle();
    if (dbError?.code === '23505') return NextResponse.json({ error: 'Já existe um modelo com esse nome.' }, { status: 409 });
    if (dbError) throw new Error(dbError.message);
    if (!data) return NextResponse.json({ error: 'Modelo não encontrado.' }, { status: 404 });
    return NextResponse.json({ model: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const ctx = await requireMaster();
    const { id } = await params;
    const db = supabaseAdmin();
    const models = await listModels(db, ctx.accountId);
    if (models.length <= 1) return NextResponse.json({ error: 'Mantenha pelo menos um modelo.' }, { status: 400 });
    const { error } = await db.from('contract_models').delete().eq('id', id).eq('account_id', ctx.accountId);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
