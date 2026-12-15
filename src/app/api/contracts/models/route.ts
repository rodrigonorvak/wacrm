import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { listModels, MODEL_COLUMNS, parseModel } from '@/lib/contracts/models';
import { requireMaster } from '@/lib/contracts/plugin';

export async function GET() {
  try {
    const ctx = await requireMaster();
    return NextResponse.json({ models: await listModels(supabaseAdmin(), ctx.accountId) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireMaster();
    const { model, error } = parseModel(await request.json().catch(() => ({})));
    if (!model) return NextResponse.json({ error }, { status: 400 });
    const { data, error: dbError } = await supabaseAdmin()
      .from('contract_models')
      .insert({ ...model, account_id: ctx.accountId, position: 1000 })
      .select(MODEL_COLUMNS)
      .single();
    if (dbError?.code === '23505') return NextResponse.json({ error: 'Já existe um modelo com esse nome.' }, { status: 409 });
    if (dbError) throw new Error(dbError.message);
    return NextResponse.json({ model: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
