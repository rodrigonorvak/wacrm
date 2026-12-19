import { supabaseAdmin } from '@/lib/flows/admin-client'
import { sendPush } from '@/lib/push/send'

/** Push to the owner's devices. The request is already saved, so a failure here is only logged. */
export async function avisarPedido(nome: string | null) {
  try {
    const db = supabaseAdmin()
    const { data: owners, error } = await db
      .from('platform_admins')
      .select('user_id')
      .eq('role', 'super_admin')
      .eq('active', true)
    if (error) throw error
    const { data: profiles, error: profileError } = await db
      .from('profiles')
      .select('user_id, account_id')
      .in('user_id', (owners ?? []).map((owner) => owner.user_id))
      .not('account_id', 'is', null)
    if (profileError) throw profileError
    await Promise.all(
      (profiles ?? []).map((profile) =>
        sendPush(
          db,
          { accountId: profile.account_id, userId: profile.user_id },
          {
            title: 'Agendamento esperando sua aprovação',
            body: nome ?? 'Abra para ver o pedido.',
            url: '/central/anuncios/aprovacoes',
            tag: 'mcp-approval',
          },
        ),
      ),
    )
  } catch (error) {
    console.error('[mcp] approval push failed:', error instanceof Error ? error.message : error)
  }
}
