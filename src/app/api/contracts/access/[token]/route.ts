import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { accessLinkInfo, ContractError, setClientPassword } from '@/lib/contracts/engine';
import { checkRateLimit } from '@/lib/rate-limit';

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return NextResponse.json(await accessLinkInfo(supabaseAdmin(), token));
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const limit = checkRateLimit(`contract-access:${ip}`, { limit: 10, windowMs: 60_000 });
  if (!limit.success) return NextResponse.json({ error: 'Muitas tentativas. Aguarde um minuto.' }, { status: 429 });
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
