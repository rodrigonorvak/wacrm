import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import { requireIntegrationAccess } from '@/lib/auth/integration-access'
import { supabaseAdmin } from '@/lib/flows/admin-client'

/** Public Embedded Signup settings (no secrets) for the connect button. */
export async function GET(request: Request) {
  try {
    await requireIntegrationAccess(request)
    const { data: app, error } = await supabaseAdmin()
      .from('platform_meta_apps')
      .select('app_id, config_id, api_version, app_secret_encrypted')
      .eq('active', true)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    // A failed lookup is not the same as "no app": let the screen retry.
    if (error) throw error
    if (!app || !app.config_id || !app.app_secret_encrypted) {
      return NextResponse.json({ available: false })
    }
    return NextResponse.json({
      available: true,
      appId: app.app_id,
      configId: app.config_id,
      apiVersion: app.api_version || 'v21.0',
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
