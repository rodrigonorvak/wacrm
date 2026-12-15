import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { contractByFormToken, ContractError, formPrefill, submitClientForm } from '@/lib/contracts/engine';
import { loadPlugin } from '@/lib/contracts/plugin';
import { parseClientData } from '@/lib/contracts/types';
import { checkRateLimit } from '@/lib/rate-limit';

export const maxDuration = 60;

/** Public: what the client form needs (no sensitive data). */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = supabaseAdmin();
  const contract = await contractByFormToken(db, token);
  if (!contract) return NextResponse.json({ state: 'invalid' }, { status: 404 });
  if (contract.status !== 'awaiting_form') return NextResponse.json({ state: 'done' });
  if (new Date(contract.form_expires_at).getTime() < Date.now()) return NextResponse.json({ state: 'expired' });
  const plugin = await loadPlugin(db, contract.account_id);
  return NextResponse.json({
    state: 'open',
    contractor: plugin?.contractor_name ?? 'Malybo',
    title: plugin?.contract_title ?? 'Contrato',
    prefill: await formPrefill(db, contract),
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const limit = checkRateLimit(`contract-form:${ip}`, { limit: 10, windowMs: 60_000 });
  if (!limit.success) return NextResponse.json({ error: 'Muitas tentativas. Aguarde um minuto.' }, { status: 429 });
  const parsed = parseClientData(await request.json().catch(() => ({})));
  if (!parsed.data) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    await submitClientForm(supabaseAdmin(), token, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ContractError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('[contracts/form] submit failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Não foi possível enviar agora. Tente de novo em instantes.' }, { status: 500 });
  }
}
