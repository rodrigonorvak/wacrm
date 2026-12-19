import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ owner: vi.fn(), decidir: vi.fn(), listar: vi.fn() }))
vi.mock('@/lib/platform-ads', () => ({ requireAdsOwner: mocks.owner }))
vi.mock('@/lib/ads-mcp/actions', () => ({ decidirPedido: mocks.decidir, listarPedidos: mocks.listar }))

import { ForbiddenError } from '@/lib/auth/account'
import { GET, PATCH } from './route'

const ID = '11111111-1111-4111-8111-111111111111'
const send = (body: unknown) =>
  PATCH(new Request('http://crm.test/r', { method: 'PATCH', body: JSON.stringify(body) }))

beforeEach(() => {
  mocks.owner.mockReset().mockResolvedValue({ userId: 'owner' })
  mocks.decidir.mockReset().mockResolvedValue({ id: ID })
  mocks.listar.mockReset().mockResolvedValue({ abertos: [], encerrados: [] })
})

describe('deciding what the agent scheduled', () => {
  it('is only for the owner', async () => {
    mocks.owner.mockRejectedValue(new ForbiddenError('Acesso restrito'))
    expect((await GET()).status).toBe(403)
    expect((await send({ id: ID, decisao: 'aprovar' })).status).toBe(403)
    expect(mocks.listar).not.toHaveBeenCalled()
    expect(mocks.decidir).not.toHaveBeenCalled()
  })

  it('records who decided', async () => {
    expect((await send({ id: ID, decisao: 'recusar', nota: ' caro ' })).status).toBe(200)
    expect(mocks.decidir).toHaveBeenCalledWith(ID, 'recusar', 'owner', 'caro')
  })

  it('refuses bad requests, and says when it is too late', async () => {
    for (const body of [null, {}, { id: ID }, { id: 'x', decisao: 'aprovar' }, { id: ID, decisao: 'executar' }]) {
      expect((await send(body)).status).toBe(400)
    }
    expect(mocks.decidir).not.toHaveBeenCalled()
    mocks.decidir.mockResolvedValue(null)
    expect((await send({ id: ID, decisao: 'aprovar' })).status).toBe(409)
  })
})
