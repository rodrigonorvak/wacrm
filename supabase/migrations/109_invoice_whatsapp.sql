-- Nota fiscal do Asaas pelo WhatsApp, e uso do WhatsApp no painel mestre.

-- NULL = desligado. Só notas emitidas a partir desta data são enviadas.
ALTER TABLE public.contract_plugins
  ADD COLUMN IF NOT EXISTS invoice_whatsapp_since DATE;

-- One row per invoice: the primary key is what prevents sending it twice.
-- Server-only (service role): RLS is on with no policies.
CREATE TABLE IF NOT EXISTS public.contract_invoice_sends (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  invoice_number TEXT,
  value NUMERIC(14, 2),
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS contract_invoice_sends_recent_idx
  ON public.contract_invoice_sends (account_id, updated_at DESC);
ALTER TABLE public.contract_invoice_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contract_invoice_sends FROM anon, authenticated;
GRANT ALL ON public.contract_invoice_sends TO service_role;

-- Messages the CRM sent, grouped for the cost panel.
CREATE OR REPLACE FUNCTION public.platform_whatsapp_usage(
  p_account_id UUID,
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ
)
RETURNS TABLE (automated BOOLEAN, template_name TEXT, total BIGINT)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT m.sender_type = 'bot', m.template_name, COUNT(*)
  FROM public.messages m
  JOIN public.conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND m.sender_type IN ('bot', 'agent')
    AND m.status <> 'failed'
    AND NOT m.sent_from_phone
    AND m.created_at >= p_from
    AND m.created_at <= p_to
  GROUP BY 1, 2;
$$;
REVOKE ALL ON FUNCTION public.platform_whatsapp_usage(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_whatsapp_usage(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- People who got a template in the last 24h: what counts for Meta's limit.
CREATE OR REPLACE FUNCTION public.platform_whatsapp_reached(p_account_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(DISTINCT c.contact_id)
  FROM public.messages m
  JOIN public.conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND m.content_type = 'template'
    AND m.sender_type IN ('bot', 'agent')
    AND m.status <> 'failed'
    AND m.created_at >= NOW() - INTERVAL '24 hours';
$$;
REVOKE ALL ON FUNCTION public.platform_whatsapp_reached(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_whatsapp_reached(UUID) TO service_role;
