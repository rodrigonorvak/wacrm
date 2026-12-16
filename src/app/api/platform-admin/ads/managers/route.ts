import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requireAdsOwner } from '@/lib/platform-ads'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const MAX_MOVES = 500

export interface AccountChange {
  id: number
  account: string
  from: string | null
  to: string | null
  by: string | null
  at: string
}

/** Last changes: who handed each account, from whom, to whom and when. */
export async function GET() {
  try {
    await requireAdsOwner()
    const admin = supabaseAdmin()
    const { data, error } = await admin
      .from('platform_ad_account_history')
      .select('id, from_user_id, to_user_id, changed_by, changed_at, account:platform_ad_accounts(name)')
      .order('changed_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(100)
    if (error) throw error
    const rows = (data ?? []) as unknown as {
      id: number
      from_user_id: string | null
      to_user_id: string | null
      changed_by: string | null
      changed_at: string
      account: { name: string } | null
    }[]
    const people = [
      ...new Set(rows.flatMap((row) => [row.from_user_id, row.to_user_id, row.changed_by]).filter((id) => id !== null)),
    ]
    const { data: profiles, error: profilesError } = people.length
      ? await admin.from('profiles').select('user_id, full_name, email').in('user_id', people)
      : { data: [], error: null }
    if (profilesError) throw profilesError
    const names = new Map((profiles ?? []).map((row) => [row.user_id as string, row.full_name || row.email]))
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? 'Pessoa removida') : null)
    const history: AccountChange[] = rows.map((row) => ({
      id: row.id,
      account: row.account?.name ?? 'Conta',
      from: nameOf(row.from_user_id),
      to: nameOf(row.to_user_id),
      by: nameOf(row.changed_by),
      at: row.changed_at,
    }))
    return NextResponse.json({ history })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Hands accounts over. Answers with the moves that undo it. */
export async function POST(request: Request) {
  try {
    const { userId } = await requireAdsOwner()
    const body = (await request.json().catch(() => null)) as { moves?: unknown } | null
    const moves = Array.isArray(body?.moves) ? (body.moves as { account?: unknown; manager?: unknown }[]) : []
    const valid =
      moves.length > 0 &&
      moves.length <= MAX_MOVES &&
      moves.every(
        (move) =>
          typeof move?.account === 'string' &&
          (move.manager === null || (typeof move.manager === 'string' && UUID.test(move.manager))),
      )
    if (!valid) return NextResponse.json({ error: 'Escolha as contas e para quem elas vão.' }, { status: 400 })

    const { data, error } = await supabaseAdmin().rpc('assign_platform_ad_accounts', {
      p_accounts: moves.map((move) => move.account),
      p_managers: moves.map((move) => move.manager),
      p_changed_by: userId,
    })
    if (error?.message.includes('invalid_manager')) {
      return NextResponse.json(
        { error: 'Esta pessoa não tem mais acesso a Anúncios. Libere em Usuários e tente de novo.' },
        { status: 409 },
      )
    }
    if (error) throw error
    return NextResponse.json({
      undo: ((data ?? []) as { account: string; previous: string | null }[]).map((row) => ({
        account: row.account,
        manager: row.previous,
      })),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
