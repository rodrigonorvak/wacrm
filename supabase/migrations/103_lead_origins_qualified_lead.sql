-- Where each lead came from and the ad identifier it arrived with, plus the
-- once-per-lead control of the QualifiedLead event sent to Meta.

-- How the contact entered the CRM. Contacts that already existed stay NULL.
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS lead_source TEXT;
ALTER TABLE public.contacts ALTER COLUMN lead_source SET DEFAULT 'manual';
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS email_normalized TEXT
  GENERATED ALWAYS AS (lower(btrim(email))) STORED;

CREATE TABLE IF NOT EXISTS public.lead_origins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('whatsapp_ad', 'site_form', 'meta_instant_form')),
  ctwa_clid TEXT,
  waba_id TEXT,
  phone_number_id TEXT,
  fbclid TEXT,
  fbc TEXT,
  fbp TEXT,
  client_ip TEXT,
  client_user_agent TEXT,
  page_url TEXT,
  leadgen_id TEXT,
  ad_id TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lead_origins_contact_idx ON public.lead_origins (contact_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS lead_origins_deal_idx ON public.lead_origins (deal_id);
CREATE INDEX IF NOT EXISTS lead_origins_account_idx ON public.lead_origins (account_id);
-- Meta repeats webhook deliveries.
CREATE UNIQUE INDEX IF NOT EXISTS lead_origins_ctwa_key
  ON public.lead_origins (contact_id, ctwa_clid) WHERE ctwa_clid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS lead_origins_leadgen_key
  ON public.lead_origins (account_id, leadgen_id) WHERE leadgen_id IS NOT NULL;

ALTER TABLE public.lead_origins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_origins_select ON public.lead_origins;
CREATE POLICY lead_origins_select ON public.lead_origins FOR SELECT
  USING (public.is_account_member(account_id));
REVOKE ALL ON public.lead_origins FROM anon;

-- One row per lead card that entered the MQL column: the "already sent" flag.
CREATE TABLE IF NOT EXISTS public.meta_mql_events (
  deal_id UUID PRIMARY KEY REFERENCES public.deals(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  pipeline_id UUID NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  stage_id UUID REFERENCES public.pipeline_stages(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'done')),
  entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS meta_mql_events_pending_idx
  ON public.meta_mql_events (entered_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS meta_mql_events_account_idx ON public.meta_mql_events (account_id);

ALTER TABLE public.meta_mql_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS meta_mql_events_select ON public.meta_mql_events;
CREATE POLICY meta_mql_events_select ON public.meta_mql_events FOR SELECT
  USING (public.is_account_member(account_id));
REVOKE ALL ON public.meta_mql_events FROM anon;

-- Every way into the column (board, form, automation, import, label) goes
-- through the deals table, so the entry is recorded here.
CREATE OR REPLACE FUNCTION public.record_mql_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pipeline_stages
    WHERE id = NEW.stage_id AND stage_type = 'qualified'
  ) THEN
    INSERT INTO public.meta_mql_events (deal_id, account_id, pipeline_id, stage_id)
    VALUES (NEW.id, NEW.account_id, NEW.pipeline_id, NEW.stage_id)
    ON CONFLICT (deal_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_mql_entry() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_record_mql_entry ON public.deals;
CREATE TRIGGER deals_record_mql_entry
  AFTER INSERT OR UPDATE OF stage_id ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.record_mql_entry();

-- Leads whose event already went out under the old name do not send again.
INSERT INTO public.meta_mql_events (deal_id, account_id, pipeline_id, stage_id, status, processed_at)
SELECT DISTINCT ON (deal_id) deal_id, account_id, pipeline_id, stage_id, 'done', now()
FROM public.meta_conversion_events
WHERE event_name = 'LeadQualified' AND deal_id IS NOT NULL
ORDER BY deal_id, created_at
ON CONFLICT (deal_id) DO NOTHING;

-- WhatsApp ad events can use the dataset set in the environment, with no
-- integration row behind them.
ALTER TABLE public.meta_conversion_events ALTER COLUMN integration_id DROP NOT NULL;
