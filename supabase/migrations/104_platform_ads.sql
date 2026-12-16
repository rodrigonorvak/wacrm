-- Anúncios no painel mestre: portfólios da empresa e todas as contas de anúncios.
-- Server-only (service role): RLS is on with no policies.

CREATE TABLE IF NOT EXISTS public.platform_ads_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  platform_app_id UUID NOT NULL REFERENCES public.platform_meta_apps(id) ON DELETE CASCADE,
  access_token_enc TEXT NOT NULL,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.platform_ads_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_ads_connections FROM anon, authenticated;

-- One row per ad account, even when the company and a client both connected it.
-- Without any source the row stays (keeps its manager) but is not shown.
CREATE TABLE IF NOT EXISTS public.platform_ad_accounts (
  ad_account_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL',
  status INTEGER,
  platform_connection_id UUID REFERENCES public.platform_ads_connections(id) ON DELETE SET NULL,
  account_id UUID REFERENCES public.meta_ads_connections(account_id) ON DELETE SET NULL,
  manager_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  last_synced_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS platform_ad_accounts_connection_idx
  ON public.platform_ad_accounts (platform_connection_id);
CREATE INDEX IF NOT EXISTS platform_ad_accounts_account_idx
  ON public.platform_ad_accounts (account_id);
CREATE INDEX IF NOT EXISTS platform_ad_accounts_manager_idx
  ON public.platform_ad_accounts (manager_user_id);
ALTER TABLE public.platform_ad_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_ad_accounts FROM anon, authenticated;
