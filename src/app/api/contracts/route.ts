import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { CONTRACT_COLUMNS, ContractError, publicContract, startContract, type ContractRow } from '@/lib/contracts/engine';
import { requireFlowsViewer, requireMaster } from '@/lib/contracts/plugin';
import { parseTerms } from '@/lib/contracts/types';

export const maxDuration = 60;

/** Numbers for the home blocks. "sent" = started since the given date, canceled ones out. */
async function summarize(accountId: string, sinceParam: string | null) {
  const since = new Date(sinceParam ?? '');
  const count = async (statuses: string[] | null) => {
    let query = supabaseAdmin().from('contracts').select('id', { count: 'exact', head: true }).eq('account_id', accountId);
    query = statuses
      ? query.in('status', statuses)
      : query.neq('status', 'canceled').gte('created_at', (Number.isNaN(since.getTime()) ? new Date(0) : since).toISOString());
    const { count: total, error } = await query;
    if (error) throw new Error(error.message);
    return total ?? 0;
  };
  const [sent, awaitingForm, awaitingSignatures, completed] = await Promise.all([
    count(null),
    count(['awaiting_form']),
    count(['sending_to_sign', 'awaiting_signatures']),
    count(['completed']),
  ]);
  return { sent, awaiting_form: awaitingForm, awaiting_signatures: awaitingSignatures, completed };
}

/** Home: ?summary=1&since=…  List: ?deal_id=… for the lead page, ?deal_ids=a,b for the board, nothing for the admin page. */
export async function GET(request: Request) {
  try {
    const { accountIds, isMaster } = await requireFlowsViewer();
    const url = new URL(request.url);
    if (isMaster && url.searchParams.has('summary')) {
      return NextResponse.json({ summary: await summarize(accountIds[0], url.searchParams.get('since')) });
    }
    let query = supabaseAdmin()
      .from('contracts')
      .select(CONTRACT_COLUMNS)
      .in('account_id', accountIds)
      .order('created_at', { ascending: false })
      .limit(200);
    const dealId = url.searchParams.get('deal_id');
    const dealIds = url.searchParams.get('deal_ids');
    if (dealId) query = query.eq('deal_id', dealId);
    else if (dealIds) query = query.in('deal_id', dealIds.split(',').filter(Boolean).slice(0, 500));
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const contracts = (data as ContractRow[]).map(publicContract);
    return NextResponse.json({
      // These links sign for someone or open the client's account: only the owner.
      contracts: isMaster
        ? contracts
        : contracts.map((contract) => ({
            ...contract,
            form_link: null,
            access_link: null,
            client_sign_link: null,
            contractor_sign_link: null,
          })),
    });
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
    const { contract, formLink, whatsappMessageId } = await startContract(supabaseAdmin(), {
      accountId: ctx.accountId,
      userId: ctx.userId,
      dealId,
      paidAmount: paid,
      terms: parsed.terms,
      modelId: typeof body.model_id === 'string' && body.model_id ? body.model_id : null,
    });
    return NextResponse.json({ contract: publicContract(contract), form_link: formLink, whatsapp_message_id: whatsappMessageId });
  } catch (error) {
    if (error instanceof ContractError) return NextResponse.json({ error: error.message }, { status: error.status });
    return toErrorResponse(error);
  }
}
