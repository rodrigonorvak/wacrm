import { supabaseAdmin } from '@/lib/flows/admin-client'
import { inviteOf, type Collaborator, type InviteRow } from '@/lib/platform-collaborators'

/** A client registered by hand in the Central, with a company of their own. */
export interface InvitedClient {
  id: string
  name: string
  email: string | null
  accountId: string
  company: string
  invite: NonNullable<Collaborator['invite']>
  /** Meta ad accounts already given to this company. */
  adAccounts: string[]
}

export async function listInvitedClients(): Promise<InvitedClient[]> {
  const admin = supabaseAdmin()
  const { data: invites, error } = await admin
    .from('team_invites')
    .select('user_id, system, phone, token_enc, expires_at, used_at, sent_at, send_error')
    .eq('system', 'client')
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  if (!invites?.length) return []
  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('user_id, full_name, email, account_id')
    .in('user_id', invites.map((row) => row.user_id))
  if (profilesError) throw profilesError
  const accountIds = (profiles ?? []).flatMap((profile) => (profile.account_id ? [profile.account_id as string] : []))
  const [companies, ads] = await Promise.all([
    admin.from('accounts').select('id, name').in('id', accountIds).is('deleted_at', null),
    admin.from('platform_ad_accounts').select('crm_account_id, name').in('crm_account_id', accountIds),
  ])
  if (companies.error) throw companies.error
  if (ads.error) throw ads.error
  const profileOf = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]))
  const companyOf = new Map((companies.data ?? []).map((company) => [company.id, company.name as string]))
  return (invites as InviteRow[]).flatMap((row) => {
    const profile = profileOf.get(row.user_id)
    const company = companyOf.get(profile?.account_id)
    // The company was deleted: nothing left to invite to.
    if (!profile || company === undefined) return []
    return [{
      id: row.user_id,
      name: profile.full_name || profile.email || 'Cliente',
      email: profile.email,
      accountId: profile.account_id,
      company,
      invite: inviteOf(row)!,
      adAccounts: (ads.data ?? []).filter((ad) => ad.crm_account_id === profile.account_id).map((ad) => ad.name as string),
    }]
  })
}
