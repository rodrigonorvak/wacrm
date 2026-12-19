import { NextResponse } from 'next/server'
import { decidirPedido, listarPedidos, type Decisao } from '@/lib/ads-mcp/actions'
import { toErrorResponse } from '@/lib/auth/account'
import { requireAdsOwner } from '@/lib/platform-ads'

const DECISOES: Decisao[] = ['aprovar', 'recusar', 'cancelar']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Actions the agent asked to schedule through the MCP. */
export async function GET() {
  try {
    await requireAdsOwner()
    return NextResponse.json(await listarPedidos())
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** The owner's decision. Nothing scheduled runs without it. */
export async function PATCH(request: Request) {
  try {
    const { userId } = await requireAdsOwner()
    const body = (await request.json().catch(() => null)) as { id?: unknown; decisao?: unknown; nota?: unknown } | null
    const decisao = DECISOES.find((item) => item === body?.decisao)
    const nota = typeof body?.nota === 'string' ? body.nota.trim() : ''
    if (typeof body?.id !== 'string' || !UUID.test(body.id) || !decisao || nota.length > 500) {
      return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    }
    const pedido = await decidirPedido(body.id, decisao, userId, nota || null)
    if (!pedido) {
      return NextResponse.json(
        { error: 'Este pedido já foi decidido ou o horário dele passou. A lista foi atualizada.' },
        { status: 409 },
      )
    }
    return NextResponse.json({ pedido })
  } catch (err) {
    return toErrorResponse(err)
  }
}
