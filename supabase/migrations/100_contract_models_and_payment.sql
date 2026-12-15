-- Contract models (negotiation presets), negotiated payments and
-- encrypted contractor data. Server-only tables: RLS on, no policies.

CREATE TABLE IF NOT EXISTS public.contract_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  defaults JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Empty = uses the main contract text saved in contract_plugins.
  body TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, name)
);
ALTER TABLE public.contract_models ENABLE ROW LEVEL SECURITY;

-- The contract keeps its own copy of the text chosen at the sale.
ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS model_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contract_body TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS asaas_charges JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Contractor name/document/phone/e-mail, encrypted by the server.
ALTER TABLE public.contract_plugins
  ADD COLUMN IF NOT EXISTS contractor_enc TEXT;

-- Sale agreed but not paid yet. NULL = paid (or not a sale).
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS payment_due_date DATE;

-- Second lock besides RLS: browsers have no privilege on these tables.
REVOKE ALL ON public.contracts, public.contract_plugins, public.contract_models FROM anon, authenticated;
GRANT ALL ON public.contracts, public.contract_plugins, public.contract_models TO service_role;

NOTIFY pgrst, 'reload schema';
