import { NextResponse } from 'next/server'
import {
  changeControl,
  explainControl,
  readChanges,
  readControl,
  type ControlLevel,
  type ControlTarget,
} from '@/lib/ads-control'
import { toErrorResponse } from '@/lib/auth/account'
import { requireAdsViewer } from '@/lib/platform-ads'

export const maxDuration = 60

const LEVELS: ControlLevel[] = ['campaign', 'adset', 'ad']

function parseTarget(input: { level?: unknown; id?: unknown; account?: unknown }): ControlTarget | null {
  const level = LEVELS.find((item) => item === input.level)
  if (!level || typeof input.id !== 'string' || typeof input.account !== 'string') return null
  if (!/^\d{5,30}$/.test(input.id) || !/^act_\d{5,30}$/.test(input.account)) return null
  return { level, id: input.id, accountId: input.account }
}

const isBudget = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

const invalid = () => NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })

function failure(err: unknown) {
  const known = explainControl(err)
  return known ? NextResponse.json({ error: known.message }, { status: known.status }) : toErrorResponse(err)
}

/** How one item is on Meta right now, and its last changes. */
export async function GET(request: Request) {
  try {
    const viewer = await requireAdsViewer()
    const query = new URL(request.url).searchParams
    const target = parseTarget({ level: query.get('level'), id: query.get('id'), account: query.get('account') })
    if (!target) return invalid()
    const [state, changes] = await Promise.all([readControl(viewer, target), readChanges(target)])
    return NextResponse.json({ state, changes })
  } catch (err) {
    return failure(err)
  }
}

/** Pauses, turns on or changes the budget of one item. The screen repeats it for many. */
export async function PATCH(request: Request) {
  try {
    const viewer = await requireAdsViewer()
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const target = body && parseTarget(body)
    if (!target) return invalid()
    const { action, value, expected } = body
    let state
    if (action === 'pause' || action === 'activate') {
      state = await changeControl(viewer, target, { action })
    } else if (action === 'budget' && target.level !== 'ad' && isBudget(value) && isBudget(expected)) {
      state = await changeControl(viewer, target, { action, value, expected })
    } else {
      return invalid()
    }
    // The change is done: failing to list the history must not look like an error.
    const changes = await readChanges(target).catch(() => null)
    return NextResponse.json({ state, changes })
  } catch (err) {
    return failure(err)
  }
}
