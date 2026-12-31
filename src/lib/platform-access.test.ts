import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  row: { role: 'collaborator', active: true, areas: ['ads'] } as Record<string, unknown>,
  adminUses: 0,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'person-1' } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.row, error: null }) }) }) }),
  }),
}))
const noData = () => {
  mocks.adminUses++
  throw new Error('data was read before the permission check')
}
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: noData }))
vi.mock('@/lib/automations/admin-client', () => ({ supabaseAdmin: noData }))

import { areaOfPath, canUseArea, jobOf, parseAreas } from './platform-areas'

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>
const modules = {
  ...import.meta.glob<Record<string, Handler>>('/src/app/api/platform-admin/**/route.ts'),
  ...import.meta.glob<Record<string, Handler>>('/src/app/api/contracts/route.ts'),
  ...import.meta.glob<Record<string, Handler>>('/src/app/api/contracts/[[]id[]]/route.ts'),
}
const ID = '11111111-1111-4111-8111-111111111111'

/** METHOD /path of every route that let this person through. */
async function openRoutes(): Promise<string[]> {
  const open: string[] = []
  for (const [file, load] of Object.entries(modules)) {
    const path = file.replace('/src/app/api/', '').replace('/route.ts', '')
    if (path === 'platform-admin/me') continue
    const routes = await load()
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
      if (!routes[method]) continue
      const request = new Request('http://crm.test/r', { method, ...(method === 'GET' ? {} : { body: '{}' }) })
      const status = await routes[method](request, { params: Promise.resolve({ id: ID }) }).then(
        (response) => response.status,
        () => 500,
      )
      if (status !== 403) open.push(`${method} ${path}`)
    }
  }
  return open.sort()
}

beforeEach(() => {
  mocks.row = { role: 'collaborator', active: true, areas: ['ads'] }
  mocks.adminUses = 0
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

// The first test loads every route, which is slow when the whole suite runs together.
describe('what each person reaches in the master panel', { timeout: 60_000 }, () => {
  it('a traffic manager reads ads and changes campaigns, nothing else', async () => {
    expect(Object.keys(modules).length).toBeGreaterThan(15)
    expect(await openRoutes()).toEqual([
      'GET platform-admin/ads',
      'GET platform-admin/ads/control',
      'GET platform-admin/ads/creatives',
      'GET platform-admin/ads/overview',
      'GET platform-admin/ads/report',
      // Each account is checked again inside: only the ones handed over.
      'PATCH platform-admin/ads/control',
    ])
  })

  it('every area together still keeps the owner actions closed', async () => {
    mocks.row = {
      role: 'collaborator',
      active: true,
      areas: ['results', 'users', 'scripts', 'notifications', 'requests', 'flows', 'ads'],
    }
    const open = await openRoutes()
    for (const closed of [
      'GET platform-admin/collaborators',
      'POST platform-admin/collaborators',
      'PATCH platform-admin/collaborators/[id]',
      'POST platform-admin/support-session',
      'POST platform-admin/accounts/[id]/members',
      'PATCH platform-admin/accounts/[id]/features',
      'DELETE platform-admin/accounts/[id]',
      'PATCH platform-admin/accounts/[id]',
      'DELETE platform-admin/users/[id]',
      'GET platform-admin/apps',
      'POST platform-admin/ads',
      'DELETE platform-admin/ads',
      'POST platform-admin/ads/sync',
      'GET platform-admin/ads/managers',
      'POST platform-admin/ads/managers',
      'POST platform-admin/ads/companies',
      'POST contracts',
      'POST contracts/[id]',
    ]) {
      expect(open).not.toContain(closed)
    }
    expect(open).toContain('GET platform-admin/overview')
    expect(open).toContain('GET contracts')
  })

  it('a deactivated collaborator reaches nothing, without reading data', async () => {
    mocks.row.active = false
    expect(await openRoutes()).toEqual([])
    expect(mocks.adminUses).toBe(0)
  })
})

describe('areas', () => {
  it('releases only what was chosen', () => {
    expect(canUseArea({ role: 'super_admin' }, 'flows')).toBe(true)
    expect(canUseArea({ role: 'collaborator', areas: ['ads'] }, 'ads')).toBe(true)
    expect(canUseArea({ role: 'collaborator', areas: ['ads'] }, 'users')).toBe(false)
    expect(canUseArea({ role: 'support', areas: ['ads'] }, 'ads')).toBe(false)
  })

  it('refuses unknown and empty lists', () => {
    expect(parseAreas(['ads', 'results'])).toEqual(['results', 'ads'])
    expect(parseAreas([])).toBeNull()
    expect(parseAreas(['ads', 'root'])).toBeNull()
    expect(parseAreas('ads')).toBeNull()
  })

  it('finds the area of a page and the name of the job', () => {
    expect(areaOfPath('/central')).toBe('results')
    expect(areaOfPath('/central/accounts/1')).toBe('results')
    expect(areaOfPath('/central/anuncios/mapa')).toBe('ads')
    expect(jobOf(['ads'])).toBe('Gestor de tráfego')
    expect(jobOf(['ads', 'users'])).toBe('Personalizado')
  })
})
