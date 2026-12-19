-- De qual empresa do CRM é cada conta de anúncios conectada pela Central.
-- A empresa vê a Visão geral dela no próprio dashboard. account_id continua
-- sendo só de quem conectou a Meta no próprio CRM.
ALTER TABLE public.platform_ad_accounts
  ADD COLUMN IF NOT EXISTS crm_account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS platform_ad_accounts_crm_account_idx
  ON public.platform_ad_accounts (crm_account_id);
NOTIFY pgrst, 'reload schema';
