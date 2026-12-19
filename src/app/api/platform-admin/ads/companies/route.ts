import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requireAdsOwner } from '@/lib/platform-ads'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Says which company of the CRM sees this ad account on its dashboard. */
export async function POST(request: Request) {
  try {
    await requireAdsOwner()
    const body = (await request.json().catch(() => null)) as { account?: unknown; company?: unknown } | null
    const account = body?.account
    const company = body?.company
    if (typeof account !== 'string' || !(company === null || (typeof company === 'string' && UUID.test(company)))) {
      return NextResponse.json({ error: 'Escolha a conta e a empresa.' }, { status: 400 })
    }
    const admin = supabaseAdmin()
    if (company) {
      const { data, error } = await admin
        .from('accounts')
        .select('id')
        .eq('id', company)
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw error
      if (!data) return NextResponse.json({ error: 'Esta empresa não existe mais no CRM.' }, { status: 404 })
    }
    const { data, error } = await admin
      .from('platform_ad_accounts')
      .update({ crm_account_id: company })
      .eq('ad_account_id', account)
      .not('platform_connection_id', 'is', null)
      .select('ad_account_id')
    if (error) throw error
    if (!data?.length) return NextResponse.json({ error: 'Esta conta não está conectada na Central.' }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
