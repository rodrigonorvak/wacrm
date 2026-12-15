import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  cancelContract,
  confirmGoal,
  ContractError,
  publicContract,
  retryContract,
  syncContract,
} from '@/lib/contracts/engine';
import { requireMaster } from '@/lib/contracts/plugin';

export const maxDuration = 60;

/** Actions from the admin page: retry | cancel | goal | check. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireMaster();
    const { id } = await params;
    const db = supabaseAdmin();
    const { data: owned } = await db.from('contracts').select('id').eq('id', id).eq('account_id', ctx.accountId).maybeSingle();
    if (!owned) return NextResponse.json({ error: 'Contrato não encontrado' }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    const contract =
      body.action === 'cancel'
        ? await cancelContract(db, id)
        : body.action === 'retry'
          ? await retryContract(db, id)
          : body.action === 'goal'
            ? await confirmGoal(db, id)
            : await syncContract(db, id);
    return NextResponse.json({ contract: publicContract(contract) });
  } catch (error) {
    if (error instanceof ContractError) return NextResponse.json({ error: error.message }, { status: error.status });
    return toErrorResponse(error);
  }
}
