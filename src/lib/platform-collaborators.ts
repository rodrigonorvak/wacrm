import { randomInt } from 'crypto'

import { requirePlatformAdmin, type PlatformAdminContext } from '@/lib/auth/platform-admin'
import { ForbiddenError } from '@/lib/auth/account'
import { emailPhotoUrl } from '@/lib/admin/email-photo'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isPlatformArea, type PlatformArea } from '@/lib/platform-areas'

export interface Collaborator {
  id: string
  name: string
  email: string | null
  photo: string | null
  areas: PlatformArea[]
  active: boolean
  /** Also uses the CRM with an account of their own. */
  hasAccount: boolean
}

/** Only the owner creates collaborators and hands out ad accounts. */
export async function requirePlatformOwner(): Promise<PlatformAdminContext> {
  const context = await requirePlatformAdmin()
  if (context.role !== 'super_admin') throw new ForbiddenError('Só o dono da plataforma pode fazer isso.')
  return context
}

// No look-alikes (0/O, 1/l/I): it is often typed from a phone.
const LETTERS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newPassword(): string {
  const pick = (from: string) => from[randomInt(from.length)]
  return `${Array.from({ length: 14 }, () => pick(LETTERS)).join('')}${pick('23456789')}${pick('#!%+')}`
}

export async function listCollaborators(): Promise<Collaborator[]> {
  const admin = supabaseAdmin()
  const { data: rows, error } = await admin
    .from('platform_admins')
    .select('user_id, areas, active')
    .eq('role', 'collaborator')
    .order('created_at')
  if (error) throw error
  if (!rows || rows.length === 0) return []
  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('user_id, full_name, email, avatar_url, account_id')
    .in('user_id', rows.map((row) => row.user_id))
  if (profilesError) throw profilesError
  const byId = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]))
  return rows.map((row) => {
    const profile = byId.get(row.user_id)
    return {
      id: row.user_id,
      name: profile?.full_name || profile?.email || 'Colaborador',
      email: profile?.email ?? null,
      photo: emailPhotoUrl(profile?.email, profile?.avatar_url),
      areas: (row.areas as unknown[]).filter(isPlatformArea),
      active: row.active,
      hasAccount: !!profile?.account_id,
    }
  })
}
