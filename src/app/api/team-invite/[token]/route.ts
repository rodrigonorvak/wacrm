import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { clientIp, limitPublicRequest } from '@/lib/shared-rate-limit'
import { acceptInvite, inviteInfo } from '@/lib/team-invites'

type Params = { params: Promise<{ token: string }> }

export async function GET(request: Request, { params }: Params) {
  const limited = await limitPublicRequest(supabaseAdmin(), 'team-invite-view', clientIp(request), 30)
  if (limited) return limited
  return NextResponse.json(await inviteInfo(supabaseAdmin(), (await params).token), {
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function POST(request: Request, { params }: Params) {
  const limited = await limitPublicRequest(supabaseAdmin(), 'team-invite', clientIp(request), 10)
  if (limited) return limited
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null
  try {
    const result = await acceptInvite(
      supabaseAdmin(),
      (await params).token,
      typeof body?.password === 'string' ? body.password : '',
    )
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result)
  } catch (error) {
    console.error('[team-invite]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Não foi possível salvar a senha.' }, { status: 500 })
  }
}
