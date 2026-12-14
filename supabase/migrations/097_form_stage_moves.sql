-- Formulários: o lead entra na etapa do formulário (dispara "Lead") e,
-- 5 minutos depois, vai para a etapa da tela final (ex.: Lead MQL).
CREATE TABLE IF NOT EXISTS public.form_stage_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  form_id uuid REFERENCES public.forms(id) ON DELETE SET NULL,
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  pipeline_id uuid NOT NULL REFERENCES public.pipelines(id) ON DELETE CASCADE,
  from_stage_id uuid NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  to_stage_id uuid NOT NULL REFERENCES public.pipeline_stages(id) ON DELETE CASCADE,
  send_meta boolean NOT NULL DEFAULT true,
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'skipped', 'failed')),
  note text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_stage_moves_due_idx ON public.form_stage_moves (run_at) WHERE status = 'pending';
-- Só o servidor (service role) lê e grava.
ALTER TABLE public.form_stage_moves ENABLE ROW LEVEL SECURITY;

-- Relógio: a cada minuto o banco chama o CRM para fazer as mudanças vencidas.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'form-stage-moves';
SELECT cron.schedule(
  'form-stage-moves',
  '* * * * *',
  $$ SELECT net.http_get(url := 'https://crm.malybo.com.br/api/forms/stage-moves', timeout_milliseconds := 55000) $$
);
