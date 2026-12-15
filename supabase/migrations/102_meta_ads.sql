-- Meta Ads: read-only campaign metrics, connected with Facebook Login for Business.
-- Server-only (service role): RLS is on with no policies.

ALTER TABLE public.platform_meta_apps
  ADD COLUMN IF NOT EXISTS ads_config_id TEXT;

CREATE TABLE IF NOT EXISTS public.meta_ads_connections (
  account_id UUID PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  platform_app_id UUID NOT NULL REFERENCES public.platform_meta_apps(id) ON DELETE CASCADE,
  access_token_enc TEXT NOT NULL,
  ad_account_id TEXT,
  ad_account_name TEXT,
  currency TEXT,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.meta_ads_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_ads_connections FROM anon, authenticated;
