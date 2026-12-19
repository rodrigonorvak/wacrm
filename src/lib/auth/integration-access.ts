import type { SupabaseClient } from '@supabase/supabase-js'
import { COMPANY_HEADER } from '@/lib/company-header'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { createClient } from '@/lib/supabase/server'
import { ForbiddenError, requireRole, UnauthorizedError } from './account'
import { getPlatformAdminSupportSession, type PlatformAdminSupportSession } from './platform-admin'

export interface IntegrationAccess {
  /** Company whose integration is being changed. */
  accountId: string
  userId: string
  /** Set when the platform owner is inside a company. */
  support: PlatformAdminSupportSession | null
  /** Reads the connection: RLS of the caller, or the service role in support. */
  db: SupabaseClient
}

/**
 * The company on the screen has to be the one the server is about to touch. A
 * support access that ended would otherwise connect the client's number to the
 * platform owner's own company.
 */
export function assertSameCompany(request: Request, accountId: string) {
  const shown = request.headers.get(COMPANY_HEADER)
  if (shown && shown !== accountId) {
    throw new ForbiddenError('O acesso a esta empresa terminou. Entre de novo pela Central.')
  }
}

/**
 * Who may connect an integration: an administrator of the company, or the
 * platform owner during a support access. Only connection routes use this;
 * conversations, contacts and deals stay on `requireRole`, which never looks
 * at the support access.
 */
export async function requireIntegrationAccess(request: Request): Promise<IntegrationAccess> {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) throw new UnauthorizedError()

  const support = await getPlatformAdminSupportSession(user.id)
  if (support) {
    assertSameCompany(request, support.accountId)
    return { accountId: support.accountId, userId: user.id, support, db: supabaseAdmin() }
  }
  const own = await requireRole('admin')
  assertSameCompany(request, own.accountId)
  return { accountId: own.accountId, userId: own.userId, support: null, db: own.supabase }
}

/** Written before the change: what cannot be recorded is not done. */
export async function auditIntegrationChange(access: IntegrationAccess, action: string, table: string) {
  if (!access.support) return
  const { error } = await supabaseAdmin().from('platform_admin_access_audit').insert({
    session_id: access.support.id,
    admin_user_id: access.userId,
    account_id: access.accountId,
    action,
    table_name: table,
  })
  if (error) {
    console.error('[support] integration audit failed:', error.message)
    throw new ForbiddenError('Não foi possível registrar a ação de suporte. Nada foi alterado.')
  }
}
