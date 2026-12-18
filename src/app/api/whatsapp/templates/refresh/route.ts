import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { refreshTemplateStatuses } from '@/lib/whatsapp/template-status-sync'

/** Called when the Templates screen opens: updates statuses only. */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    return NextResponse.json({ changed: await refreshTemplateStatuses(supabase, accountId) })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('[templates/refresh]', error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'Não foi possível atualizar a situação dos modelos.' },
      { status: 502 },
    )
  }
}
