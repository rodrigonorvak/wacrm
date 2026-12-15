import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { accessLinkInfo, ContractError, setClientPassword } from '@/lib/contracts/engine';
import { clientIp, limitPublicRequest } from '@/lib/shared-rate-limit';

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await limitPublicRequest(supabaseAdmin(), 'contract-view', clientIp(request), 30);
  if (limited) return limited;
  return NextResponse.json(await accessLinkInfo(supabaseAdmin(), token));
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const limited = await limitPublicRequest(supabaseAdmin(), 'contract-access', clientIp(request), 10);
  if (limited) return limited;
  const body = (await request.json().catch(() => ({}))) as { password?: unknown };
  const password = typeof body.password === 'string' ? body.password : '';
  try {
    const result = await setClientPassword(supabaseAdmin(), token, password);
    return NextResponse.json({ ok: true, email: result.email });
  } catch (error) {
    if (error instanceof ContractError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Não foi possível salvar a senha.' }, { status: 500 });
  }
}
