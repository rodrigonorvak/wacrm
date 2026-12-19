-- Agendamentos do MCP só rodam depois do ok do administrador mestre na Central.

ALTER TABLE public.mcp_scheduled_actions
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS context JSONB,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS decided_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS decision_note TEXT;

ALTER TABLE public.mcp_scheduled_actions
  DROP CONSTRAINT IF EXISTS mcp_scheduled_actions_status_check,
  ADD CONSTRAINT mcp_scheduled_actions_status_check CHECK (
    status IN ('awaiting', 'pending', 'running', 'done', 'failed', 'canceled', 'rejected', 'expired')
  ),
  ALTER COLUMN status SET DEFAULT 'awaiting';

-- What was scheduled before this rule also waits for a decision.
UPDATE public.mcp_scheduled_actions SET status = 'awaiting' WHERE status = 'pending' AND approved_at IS NULL;

-- The lock itself: without an approval the row cannot even be due to run.
ALTER TABLE public.mcp_scheduled_actions
  DROP CONSTRAINT IF EXISTS mcp_scheduled_actions_approved_check,
  ADD CONSTRAINT mcp_scheduled_actions_approved_check CHECK (
    status NOT IN ('pending', 'running') OR approved_at IS NOT NULL
  );

DROP INDEX IF EXISTS public.mcp_scheduled_actions_due_idx;
CREATE INDEX mcp_scheduled_actions_due_idx
  ON public.mcp_scheduled_actions (run_at) WHERE status IN ('awaiting', 'pending', 'running');

NOTIFY pgrst, 'reload schema';
