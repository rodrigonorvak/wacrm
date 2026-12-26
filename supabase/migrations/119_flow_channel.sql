-- 119: cada fluxo pertence a um canal. Os que já existem continuam no WhatsApp.
-- Pode rodar mais de uma vez.
ALTER TABLE public.flows
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_channel_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_channel_check
  CHECK (channel IN ('whatsapp', 'instagram'));

-- Kept on the run: every message of it goes out where it started.
ALTER TABLE public.flow_runs
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE public.flow_runs DROP CONSTRAINT IF EXISTS flow_runs_channel_check;
ALTER TABLE public.flow_runs ADD CONSTRAINT flow_runs_channel_check
  CHECK (channel IN ('whatsapp', 'instagram'));

NOTIFY pgrst, 'reload schema';
