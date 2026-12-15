import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { CONTRACT_COLUMNS, ContractError, publicContract, startContract, type ContractRow } from '@/lib/contracts/engine';
import { requireMaster } from '@/lib/contracts/plugin';
import { parseTerms } from '@/lib/contracts/types';

export const maxDuration = 60;

/** List: ?deal_id=… for the lead page, ?deal_ids=a,b for the board, nothing for the admin page. */
export async function GET(request: Request) {
  try {
    const ctx = await requireMaster();
    const url = new URL(request.url);
    let query = supabaseAdmin()
      .from('contracts')
      .select(CONTRACT_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false })
      .limit(200);
    const dealId = url.searchParams.get('deal_id');
    const dealIds = url.searchParams.get('deal_ids');
    if (dealId) query = query.eq('deal_id', dealId);
    else if (dealIds) query = query.in('deal_id', dealIds.split(',').filter(Boolean).slice(0, 500));
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return NextResponse.json({ contracts: (data as ContractRow[]).map(publicContract) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireMaster();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const dealId = typeof body.deal_id === 'string' ? body.deal_id : '';
    if (!dealId) return NextResponse.json({ error: 'deal_id obrigatório' }, { status: 400 });
    const parsed = parseTerms(body.terms);
    if (!parsed.terms) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const paid =
      parsed.terms.first_payment?.amount ??
      (typeof body.paid_amount === 'number' && Number.isFinite(body.paid_amount) ? body.paid_amount : null);
    const { contract, formLink } = await startContract(supabaseAdmin(), {
      accountId: ctx.accountId,
      userId: ctx.userId,
      dealId,
      paidAmount: paid,
      terms: parsed.terms,
      modelId: typeof body.model_id === 'string' && body.model_id ? body.model_id : null,
    });
    return NextResponse.json({ contract: publicContract(contract), form_link: formLink });
  } catch (error) {
    if (error instanceof ContractError) return NextResponse.json({ error: error.message }, { status: error.status });
    return toErrorResponse(error);
  }
}
