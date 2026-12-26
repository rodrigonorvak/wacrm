-- 124: ações e lógica dos fluxos (etapa 5 da correção das automações).
--
--   1. Novos tipos de passo: ações, randomizador, iniciar outra automação, etapa de IA e comentário.
--   2. Aviso para a equipe enviado por um fluxo.
--   3. Um fluxo que só espera não impede a pessoa de entrar em outro.
--   4. Trava contra automações que iniciam umas às outras sem fim.
--   5. Criar negócio e mover de etapa, conferindo a empresa de tudo.
--
-- Só acrescenta. Pode rodar mais de uma vez.

ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start', 'send_buttons', 'send_list', 'send_message', 'send_media',
    'collect_input', 'condition', 'set_tag', 'handoff', 'http_fetch', 'end',
    'wait', 'message', 'actions', 'randomizer', 'start_flow', 'ai', 'note'
  ));

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'conversation_assigned', 'deal_reminder', 'lead_awaiting',
    'platform_message', 'follow_up_due', 'flow_notice'
  ));

-- How many flows started this one in a row without the person writing.
ALTER TABLE public.flow_runs ADD COLUMN IF NOT EXISTS hops INTEGER NOT NULL DEFAULT 0;

-- Waits now last up to a year. Only a run that is talking to the person is
-- exclusive; the ones parked in a wait are not.
DROP INDEX IF EXISTS public.idx_one_active_run_per_contact;
CREATE UNIQUE INDEX idx_one_active_run_per_contact
  ON public.flow_runs(account_id, contact_id)
  WHERE status = 'active' AND resume_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_flow_runs_parked
  ON public.flow_runs(account_id, contact_id, flow_id)
  WHERE status = 'active' AND resume_at IS NOT NULL;

-- p_mode "create": puts the contact in the pipeline, unless it already has an
-- open deal there. "move": takes its latest open deal of the pipeline to the
-- stage. `changed` is false when there was nothing to do; no row = no deal.
CREATE OR REPLACE FUNCTION public.flow_place_deal(
  p_account_id UUID, p_user_id UUID, p_contact_id UUID, p_conversation_id UUID,
  p_pipeline_id UUID, p_stage_id UUID, p_mode TEXT
) RETURNS TABLE (deal_id UUID, changed BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title TEXT;
  v_deal UUID;
  v_stage UUID;
BEGIN
  SELECT COALESCE(NULLIF(BTRIM(c.name), ''), c.phone, 'Sem nome') INTO v_title
  FROM contacts c WHERE c.id = p_contact_id AND c.account_id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'contact_not_found'; END IF;
  PERFORM 1 FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
  WHERE s.id = p_stage_id AND p.id = p_pipeline_id AND p.account_id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'stage_not_found'; END IF;
  IF p_conversation_id IS NOT NULL THEN
    PERFORM 1 FROM conversations v
    WHERE v.id = p_conversation_id AND v.account_id = p_account_id AND v.contact_id = p_contact_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'conversation_not_found'; END IF;
  END IF;

  -- Same lock of the older automations, so the two never create it twice.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    p_account_id::text || ':' || p_pipeline_id::text || ':' || p_contact_id::text, 0));
  SELECT d.id, d.stage_id INTO v_deal, v_stage FROM deals d
  WHERE d.account_id = p_account_id AND d.pipeline_id = p_pipeline_id
    AND d.contact_id = p_contact_id AND d.status = 'open'
  ORDER BY d.created_at DESC LIMIT 1;

  IF p_mode = 'create' THEN
    IF v_deal IS NOT NULL THEN RETURN QUERY SELECT v_deal, FALSE; RETURN; END IF;
    INSERT INTO deals (account_id, user_id, pipeline_id, stage_id, contact_id, conversation_id, title, value, currency, status)
    VALUES (p_account_id, p_user_id, p_pipeline_id, p_stage_id, p_contact_id, p_conversation_id, v_title, 0,
      COALESCE((SELECT a.default_currency FROM accounts a WHERE a.id = p_account_id), 'BRL'), 'open')
    RETURNING id INTO v_deal;
    RETURN QUERY SELECT v_deal, TRUE;
  ELSIF p_mode = 'move' THEN
    IF v_deal IS NULL THEN RETURN; END IF;
    IF v_stage = p_stage_id THEN RETURN QUERY SELECT v_deal, FALSE; RETURN; END IF;
    UPDATE deals SET stage_id = p_stage_id, silence_started_at = NULL WHERE id = v_deal;
    RETURN QUERY SELECT v_deal, TRUE;
  ELSE
    RAISE EXCEPTION 'invalid_mode';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.flow_place_deal(uuid, uuid, uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.flow_place_deal(uuid, uuid, uuid, uuid, uuid, uuid, text) TO service_role;
