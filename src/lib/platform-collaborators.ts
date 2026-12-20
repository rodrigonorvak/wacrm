import { requirePlatformAdmin, type PlatformAdminContext } from '@/lib/auth/platform-admin'
import { ForbiddenError } from '@/lib/auth/account'
import { emailPhotoUrl } from '@/lib/admin/email-photo'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isPlatformArea, type PlatformArea } from '@/lib/platform-areas'
import { decryptText } from '@/lib/contracts/crypto'
import { inviteUrl, type InviteSystem, type TeamSystem } from '@/lib/team-invites'

export interface Collaborator {
  id: string
  name: string
  email: string | null
  photo: string | null
  /** Where the person works: the agency's CRM or this panel. */
  system: TeamSystem
  /** Only for the panel. */
  areas: PlatformArea[]
  active: boolean
  /** Also uses the CRM with an account of their own. */
  hasAccount: boolean
  /** Null for who already had a login when added. */
  invite: {
    status: 'accepted' | 'sent' | 'not_sent' | 'expired'
    phone: string
    /** Only while it still works. */
    link: string | null
    error: string | null
  } | null
}

/** Only the owner creates collaborators and hands out ad accounts. */
export async function requirePlatformOwner(): Promise<PlatformAdminContext> {
  const context = await requirePlatformAdmin()
  if (context.role !== 'super_admin') throw new ForbiddenError('Só o dono da plataforma pode fazer isso.')
  return context
}

/** The agency's own CRM: the owner's account, even during a support session. */
export async function agencyAccountId(ownerId: string): Promise<string> {
  const { data, error } = await supabaseAdmin()
    .from('profiles')
    .select('account_id')
    .eq('user_id', ownerId)
    .maybeSingle()
  if (error) throw error
  if (!data?.account_id) throw new Error('o dono da plataforma está sem conta no CRM')
  return data.account_id as string
}

export interface InviteRow {
  user_id: string
  system: InviteSystem
  phone: string
  token_enc: string
  expires_at: string
  used_at: string | null
  sent_at: string | null
  send_error: string | null
}

export function inviteOf(row: InviteRow | undefined): Collaborator['invite'] {
  if (!row) return null
  const open = !row.used_at && new Date(row.expires_at).getTime() > Date.now()
  let link: string | null = null
  try {
    link = open ? inviteUrl(decryptText(row.token_enc)) : null
  } catch {
    // Key rotated: the link is just not shown.
  }
  return {
    status: row.used_at ? 'accepted' : !open ? 'expired' : row.sent_at ? 'sent' : 'not_sent',
    phone: row.phone,
    link,
    error: row.send_error,
  }
}

export async function listCollaborators(): Promise<Collaborator[]> {
  const admin = supabaseAdmin()
  const [panel, invited] = await Promise.all([
    admin.from('platform_admins').select('user_id, role, areas, active').order('created_at'),
    admin
      .from('team_invites')
      .select('user_id, system, phone, token_enc, expires_at, used_at, sent_at, send_error')
      .neq('system', 'client')
      .order('created_at'),
  ])
  if (panel.error) throw panel.error
  if (invited.error) throw invited.error
  const panelRows = (panel.data ?? []).filter((row) => row.role === 'collaborator')
  const inPanel = new Set((panel.data ?? []).map((row) => row.user_id))
  const invites = new Map(((invited.data ?? []) as InviteRow[]).map((row) => [row.user_id, row]))
  const salesIds = [...invites.values()]
    .filter((row) => row.system === 'crm' && !inPanel.has(row.user_id))
    .map((row) => row.user_id)
  const ids = [...panelRows.map((row) => row.user_id as string), ...salesIds]
  if (ids.length === 0) return []
  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('user_id, full_name, email, avatar_url, account_id, access_status')
    .in('user_id', ids)
  if (profilesError) throw profilesError
  const byId = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]))
  const person = (id: string) => {
    const profile = byId.get(id)
    return {
      id,
      name: profile?.full_name || profile?.email || 'Colaborador',
      email: profile?.email ?? null,
      photo: emailPhotoUrl(profile?.email, profile?.avatar_url),
      hasAccount: !!profile?.account_id,
      invite: inviteOf(invites.get(id)),
    }
  }
  return [
    ...panelRows.map((row) => ({
      ...person(row.user_id),
      system: 'panel' as const,
      areas: (row.areas as unknown[]).filter(isPlatformArea),
      active: row.active as boolean,
    })),
    ...salesIds.map((id) => ({
      ...person(id),
      system: 'crm' as const,
      areas: [],
      active: byId.get(id)?.access_status === 'approved',
    })),
  ]
}
