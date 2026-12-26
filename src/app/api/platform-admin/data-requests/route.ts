import { NextResponse } from 'next/server'
import { ForbiddenError, toErrorResponse } from '@/lib/auth/account'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { listPendingDeletions, resolveDeletion } from '@/lib/meta-data-requests'

async function requireOwner() {
  const ctx = await requirePlatformAdmin()
  if (ctx.role !== 'super_admin') throw new ForbiddenError('Acesso restrito ao administrador mestre')
  return ctx
}

export async function GET() {
  try {
    await requireOwner()
    return NextResponse.json({ requests: await listPendingDeletions() })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** The owner erased by hand what this person asked. */
export async function PATCH(request: Request) {
  try {
    const { userId } = await requireOwner()
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null
    if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) {
      return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    }
    await resolveDeletion(body.id, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}
