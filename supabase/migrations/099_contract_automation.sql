-- Contract automation (master-only plugins Asaas + Autentique).
-- Everything here is read/written by the server with the service role:
-- RLS is on with no policies, so browsers never touch it directly.

CREATE TABLE IF NOT EXISTS public.contract_plugins (
  account_id UUID PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  asaas_env TEXT NOT NULL DEFAULT 'sandbox' CHECK (asaas_env IN ('sandbox', 'production')),
  asaas_key_enc TEXT,
  autentique_key_enc TEXT,
  autentique_webhook_secret_enc TEXT,
  autentique_sandbox BOOLEAN NOT NULL DEFAULT TRUE,
  contractor_name TEXT NOT NULL DEFAULT '',
  contractor_email TEXT NOT NULL DEFAULT '',
  contractor_phone TEXT NOT NULL DEFAULT '',
  contractor_document TEXT NOT NULL DEFAULT '',
  email_sender_id UUID,
  contract_title TEXT NOT NULL DEFAULT 'Contrato de prestação de serviços',
  contract_template TEXT NOT NULL DEFAULT '',
  app_download_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.contract_plugins ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.pipeline_stages
  ADD COLUMN IF NOT EXISTS contract_automation BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_form' CHECK (status IN (
    'awaiting_form', 'sending_to_sign', 'awaiting_signatures', 'finalizing',
    'completed', 'failed', 'canceled'
  )),
  lead_name TEXT NOT NULL DEFAULT '',
  paid_amount NUMERIC(12, 2),
  terms JSONB NOT NULL DEFAULT '{}'::jsonb,
  form_token_hash TEXT NOT NULL UNIQUE,
  form_token_enc TEXT NOT NULL,
  form_expires_at TIMESTAMPTZ NOT NULL,
  client_data_enc TEXT,
  autentique_document_id TEXT UNIQUE,
  client_sign_link TEXT,
  contractor_sign_link TEXT,
  client_signed_at TIMESTAMPTZ,
  contractor_signed_at TIMESTAMPTZ,
  asaas_customer_id TEXT,
  asaas_installment_payment_id TEXT,
  asaas_subscription_id TEXT,
  client_user_id UUID,
  client_account_id UUID,
  welcome_sent_at TIMESTAMPTZ,
  last_error TEXT,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contracts_account_created ON public.contracts(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contracts_deal ON public.contracts(deal_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON public.contracts(status);
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.contracts;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON public.contract_plugins;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.contract_plugins
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Fallback when the Autentique webhook is not configured: check pending
-- signatures every 10 minutes (idempotent route).
DO $$
BEGIN
  PERFORM cron.unschedule('contract-sync') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'contract-sync');
  PERFORM cron.schedule('contract-sync', '*/10 * * * *',
    $cron$SELECT net.http_get('https://crm.malybo.com.br/api/contracts/sync')$cron$);
END $$;

-- Client's "criar minha senha" link (7 days), kept encrypted so the
-- master can copy it again from the admin page.
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS access_token_hash TEXT UNIQUE;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS access_token_enc TEXT;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS access_expires_at TIMESTAMPTZ;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS access_used_at TIMESTAMPTZ;
