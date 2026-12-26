-- 115: base do motor de fluxos (etapa A do plano omnichannel).
--
--   1. Conversa: canal e controle da automação durante atendimento humano.
--   2. Versões publicadas: quem está no meio do fluxo não muda quando ele é editado.
--   3. Espera por tempo, com fila retomável.
--
-- Só acrescenta. Pode rodar mais de uma vez.

-- ============================================================
-- 1. Conversas e pausa por empresa
-- ============================================================
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp',
  ADD COLUMN IF NOT EXISTS automation_paused_until TIMESTAMPTZ,
  -- TRUE while a person is in charge. It is not derived from
  -- assigned_agent_id: automations assign conversations just to distribute
  -- them, and that must keep the bot running.
  ADD COLUMN IF NOT EXISTS automation_held BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS conversations_channel_check;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_channel_check
  CHECK (channel IN ('whatsapp', 'instagram', 'messenger'));

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS automation_pause_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE public.accounts DROP CONSTRAINT IF EXISTS accounts_automation_pause_minutes_check;
ALTER TABLE public.accounts ADD CONSTRAINT accounts_automation_pause_minutes_check
  CHECK (automation_pause_minutes BETWEEN 0 AND 10080);

-- ============================================================
-- 2. Versões publicadas
-- ============================================================
CREATE TABLE IF NOT EXISTS public.flow_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  entry_node_id TEXT,
  fallback_policy JSONB NOT NULL,
  nodes JSONB NOT NULL,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (flow_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_flow_versions_account ON public.flow_versions(account_id);
ALTER TABLE public.flow_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_versions_select ON public.flow_versions;
CREATE POLICY flow_versions_select ON public.flow_versions FOR SELECT
  USING (public.is_account_member(account_id));
REVOKE ALL ON public.flow_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.flow_versions TO authenticated;
GRANT ALL ON public.flow_versions TO service_role;

ALTER TABLE public.flows
  ADD COLUMN IF NOT EXISTS published_version_id UUID
    REFERENCES public.flow_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_unpublished_changes BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.flow_runs
  ADD COLUMN IF NOT EXISTS version_id UUID
    REFERENCES public.flow_versions(id) ON DELETE SET NULL,
  -- Set while the run sits in a timed wait. The status stays 'active', so the
  -- one-active-run-per-contact index keeps working.
  ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wait_count INTEGER NOT NULL DEFAULT 0;

-- Snapshot what is live today, so nothing changes for flows already running.
INSERT INTO public.flow_versions (
  flow_id, account_id, version_number, name, trigger_type, trigger_config,
  entry_node_id, fallback_policy, nodes
)
SELECT f.id, f.account_id, 1, f.name, f.trigger_type, f.trigger_config,
       f.entry_node_id, f.fallback_policy,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'node_key', n.node_key, 'node_type', n.node_type, 'config', n.config,
           'position_x', n.position_x, 'position_y', n.position_y
         ) ORDER BY n.created_at, n.node_key)
         FROM public.flow_nodes n WHERE n.flow_id = f.id
       ), '[]'::jsonb)
FROM public.flows f
WHERE (f.status = 'active' OR EXISTS (
        SELECT 1 FROM public.flow_runs r WHERE r.flow_id = f.id AND r.status = 'active'))
  AND NOT EXISTS (SELECT 1 FROM public.flow_versions v WHERE v.flow_id = f.id);

UPDATE public.flows f SET published_version_id = v.id
FROM public.flow_versions v
WHERE v.flow_id = f.id AND v.version_number = 1 AND f.published_version_id IS NULL;

UPDATE public.flow_runs r SET version_id = f.published_version_id
FROM public.flows f
WHERE f.id = r.flow_id AND r.status = 'active' AND r.version_id IS NULL;

-- ============================================================
-- 3. Bloco de espera e fila
-- ============================================================
ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start', 'send_buttons', 'send_list', 'send_message', 'send_media',
    'collect_input', 'condition', 'set_tag', 'handoff', 'http_fetch', 'end',
    'wait'
  ));

ALTER TABLE public.flow_run_events DROP CONSTRAINT IF EXISTS flow_run_events_event_type_check;
ALTER TABLE public.flow_run_events ADD CONSTRAINT flow_run_events_event_type_check
  CHECK (event_type IN (
    'started', 'node_entered', 'message_sent', 'reply_received',
    'fallback_fired', 'handoff', 'timeout', 'error', 'completed',
    'waiting', 'resumed'
  ));

CREATE TABLE IF NOT EXISTS public.flow_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  flow_run_id UUID NOT NULL REFERENCES public.flow_runs(id) ON DELETE CASCADE,
  node_key TEXT NOT NULL,
  run_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed', 'canceled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_jobs_one_pending_per_run
  ON public.flow_jobs(flow_run_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_flow_jobs_due
  ON public.flow_jobs(run_at) WHERE status IN ('pending', 'running');
ALTER TABLE public.flow_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.flow_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.flow_jobs TO service_role;

-- ============================================================
-- 4. Funções
-- ============================================================

-- A person took over: end what was waiting for the customer's answer. Timed
-- waits stay, and continue once the bot is back.
CREATE OR REPLACE FUNCTION public.end_prompting_flow_runs(p_account_id UUID, p_contact_id UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE flow_runs
  SET status = 'paused_by_agent', ended_at = NOW(), end_reason = 'agent_replied'
  WHERE account_id = p_account_id AND contact_id = p_contact_id
    AND status = 'active' AND resume_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.pause_conversation_automation(
  p_account_id UUID, p_conversation_id UUID
) RETURNS TIMESTAMPTZ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_contact UUID;
  v_until TIMESTAMPTZ;
BEGIN
  UPDATE conversations c
  SET automation_paused_until = CASE WHEN a.automation_pause_minutes = 0
        THEN c.automation_paused_until
        ELSE GREATEST(c.automation_paused_until,
                      NOW() + make_interval(mins => a.automation_pause_minutes)) END
  FROM accounts a
  WHERE c.id = p_conversation_id AND c.account_id = p_account_id AND a.id = c.account_id
  RETURNING c.contact_id, c.automation_paused_until INTO v_contact, v_until;
  IF v_contact IS NOT NULL THEN
    PERFORM end_prompting_flow_runs(p_account_id, v_contact);
  END IF;
  RETURN v_until;
END $$;

CREATE OR REPLACE FUNCTION public.sync_conversation_automation_hold()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    NEW.automation_held := FALSE;
    NEW.automation_paused_until := NULL;
  ELSIF NEW.assigned_agent_id IS DISTINCT FROM OLD.assigned_agent_id THEN
    IF NEW.assigned_agent_id IS NULL THEN
      NEW.automation_held := FALSE;
    ELSIF auth.uid() IS NOT NULL THEN
      -- A signed-in person assigned it. Server-side assignments decide
      -- for themselves by writing automation_held.
      NEW.automation_held := TRUE;
    END IF;
  END IF;
  IF NEW.automation_held AND NOT OLD.automation_held THEN
    PERFORM end_prompting_flow_runs(NEW.account_id, NEW.contact_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS conversation_automation_hold ON public.conversations;
CREATE TRIGGER conversation_automation_hold
  BEFORE UPDATE OF status, assigned_agent_id, automation_held ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.sync_conversation_automation_hold();

-- Replaces the draft graph in one transaction: a failed save keeps the old one.
CREATE OR REPLACE FUNCTION public.replace_flow_nodes(
  p_account_id UUID, p_flow_id UUID, p_nodes JSONB
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM flows WHERE id = p_flow_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'flow_not_found'; END IF;
  DELETE FROM flow_nodes WHERE flow_id = p_flow_id;
  INSERT INTO flow_nodes (flow_id, node_key, node_type, config, position_x, position_y, created_at)
  SELECT p_flow_id, n->>'node_key', n->>'node_type', COALESCE(n->'config', '{}'::jsonb),
         COALESCE((n->>'position_x')::numeric, 0)::int,
         COALESCE((n->>'position_y')::numeric, 0)::int,
         -- Keeps the author's order in the list view.
         NOW() + ord * INTERVAL '1 microsecond'
  FROM jsonb_array_elements(p_nodes) WITH ORDINALITY AS t(n, ord);
END $$;

-- Publishes exactly the content the server validated.
CREATE OR REPLACE FUNCTION public.publish_flow_version(
  p_account_id UUID, p_flow_id UUID, p_user_id UUID, p_name TEXT,
  p_trigger_type TEXT, p_trigger_config JSONB, p_entry_node_id TEXT,
  p_fallback_policy JSONB, p_nodes JSONB
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM 1 FROM flows WHERE id = p_flow_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'flow_not_found'; END IF;
  INSERT INTO flow_versions (flow_id, account_id, version_number, name, trigger_type,
    trigger_config, entry_node_id, fallback_policy, nodes, published_by)
  SELECT p_flow_id, p_account_id, COALESCE(MAX(version_number), 0) + 1, p_name,
    p_trigger_type, p_trigger_config, p_entry_node_id, p_fallback_policy, p_nodes, p_user_id
  FROM flow_versions WHERE flow_id = p_flow_id
  RETURNING id INTO v_id;
  UPDATE flows SET status = 'active', published_version_id = v_id,
    has_unpublished_changes = FALSE, updated_at = NOW()
  WHERE id = p_flow_id;
  RETURN v_id;
END $$;

-- Parks the run and queues its wake-up together. FALSE = someone else moved it.
CREATE OR REPLACE FUNCTION public.schedule_flow_wait(
  p_run_id UUID, p_expected_key TEXT, p_node_key TEXT, p_run_at TIMESTAMPTZ
) RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_account UUID;
BEGIN
  UPDATE flow_runs
  SET current_node_key = p_node_key, resume_at = p_run_at,
      wait_count = wait_count + 1, last_advanced_at = NOW()
  WHERE id = p_run_id AND status = 'active' AND resume_at IS NULL
    AND current_node_key IS NOT DISTINCT FROM p_expected_key
  RETURNING account_id INTO v_account;
  IF v_account IS NULL THEN RETURN FALSE; END IF;
  INSERT INTO flow_jobs (account_id, flow_run_id, node_key, run_at)
  VALUES (v_account, p_run_id, p_node_key, p_run_at);
  RETURN TRUE;
END $$;

-- Takes due jobs, one per company in turn, skipping conversations where a
-- person is in charge. Jobs locked for 10+ minutes belong to a worker that died.
CREATE OR REPLACE FUNCTION public.claim_flow_jobs(p_limit INTEGER DEFAULT 10)
RETURNS SETOF public.flow_jobs LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH due AS (
    SELECT j.id, j.run_at,
           ROW_NUMBER() OVER (PARTITION BY j.account_id ORDER BY j.run_at) AS turn
    FROM flow_jobs j
    JOIN flow_runs r ON r.id = j.flow_run_id
    LEFT JOIN conversations c ON c.id = r.conversation_id
    WHERE (j.status = 'pending' AND j.run_at <= NOW()
           AND NOT COALESCE(c.automation_held, FALSE)
           AND COALESCE(c.automation_paused_until, '-infinity') <= NOW())
       OR (j.status = 'running' AND j.locked_at < NOW() - INTERVAL '10 minutes')
  ), picked AS (
    SELECT j.id FROM flow_jobs j JOIN due ON due.id = j.id
    WHERE j.status = 'pending'
       OR (j.status = 'running' AND j.locked_at < NOW() - INTERVAL '10 minutes')
    ORDER BY due.turn, due.run_at
    LIMIT GREATEST(1, LEAST(p_limit, 50))
    FOR UPDATE OF j SKIP LOCKED
  )
  UPDATE flow_jobs j
  SET status = 'running', locked_at = NOW(), attempts = j.attempts + 1
  FROM picked WHERE j.id = picked.id
  RETURNING j.*;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'end_prompting_flow_runs(uuid, uuid)',
    'pause_conversation_automation(uuid, uuid)',
    'sync_conversation_automation_hold()',
    'replace_flow_nodes(uuid, uuid, jsonb)',
    'publish_flow_version(uuid, uuid, uuid, text, text, jsonb, text, jsonb, jsonb)',
    'schedule_flow_wait(uuid, text, text, timestamptz)',
    'claim_flow_jobs(integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- Same scheduler already used by forms and contracts. The route only runs
-- what is already due, so an extra call changes nothing.
SELECT cron.schedule(
  'flow-jobs',
  '* * * * *',
  $$ SELECT net.http_get(url := 'https://crm.malybo.com.br/api/flows/jobs', timeout_milliseconds := 55000) $$
);

NOTIFY pgrst, 'reload schema';
