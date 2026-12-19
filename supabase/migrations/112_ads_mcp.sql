-- MCP de campanhas: auditoria das escritas e ações agendadas pelo agente.
-- Server-only (service role): RLS is on with no policies.

ALTER TABLE public.platform_meta_apps
  ADD COLUMN IF NOT EXISTS ads_manage_config_id TEXT;

CREATE TABLE IF NOT EXISTS public.mcp_scheduled_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool TEXT NOT NULL,
  params JSONB NOT NULL,
  run_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed', 'canceled')),
  result JSONB,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS mcp_scheduled_actions_due_idx
  ON public.mcp_scheduled_actions (run_at) WHERE status IN ('pending', 'running');
ALTER TABLE public.mcp_scheduled_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_scheduled_actions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.mcp_scheduled_actions TO service_role;

-- 'started' that never changes means the answer was lost: check on Meta.
CREATE TABLE IF NOT EXISTS public.mcp_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tool TEXT NOT NULL,
  params JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'ok', 'error')),
  result JSONB,
  affected_id TEXT,
  schedule_id UUID REFERENCES public.mcp_scheduled_actions(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS mcp_audit_log_created_idx ON public.mcp_audit_log (created_at DESC);
ALTER TABLE public.mcp_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_audit_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.mcp_audit_log TO service_role;

-- Same scheduler as the forms: the route only runs what is due.
SELECT cron.schedule(
  'mcp-scheduled-actions',
  '* * * * *',
  $$ SELECT net.http_get(url := 'https://crm.malybo.com.br/api/mcp/agendamentos', timeout_milliseconds := 55000) $$
);

NOTIFY pgrst, 'reload schema';
