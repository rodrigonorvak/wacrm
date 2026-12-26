import type { MetaAppRow } from '@/lib/meta-apps'

/** Has to be registered in the Meta app exactly like this. */
export function callbackUrl(app: Pick<MetaAppRow, 'redirect_uri'>, request: Request): string {
  return `${new URL(app.redirect_uri || request.url).origin}/api/integrations/instagram/callback`
}
