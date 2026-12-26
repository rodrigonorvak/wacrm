-- 123: bloco de mensagem com vários conteúdos (etapa 4 da correção das automações).
--
--   1. Novo tipo de passo "message".
--   2. Onde a pessoa está dentro da mensagem, e prazo das perguntas.
--   3. Links dos botões que abrem um site, com a contagem de cliques.
--   4. Áudio entre os arquivos dos fluxos.
--
-- Só acrescenta. Pode rodar mais de uma vez.

ALTER TABLE public.flow_nodes DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;
ALTER TABLE public.flow_nodes ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start', 'send_buttons', 'send_list', 'send_message', 'send_media',
    'collect_input', 'condition', 'set_tag', 'handoff', 'http_fetch', 'end',
    'wait', 'message'
  ));

-- "sending:…", "choice:…" or "question:<content>:…". The random ending makes
-- each visit unique, so two answers at once never move the run twice.
ALTER TABLE public.flow_runs ADD COLUMN IF NOT EXISTS block_state TEXT;
-- Set when the job is the deadline of a question, not a wait.
ALTER TABLE public.flow_jobs ADD COLUMN IF NOT EXISTS block_state TEXT;

-- Waits for the answer and queues its deadline together. FALSE = someone else moved it.
CREATE OR REPLACE FUNCTION public.schedule_flow_question(
  p_run_id UUID, p_node_key TEXT, p_expected TEXT, p_state TEXT, p_run_at TIMESTAMPTZ
) RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_account UUID;
BEGIN
  UPDATE flow_runs
  SET block_state = p_state, reprompt_count = 0, last_advanced_at = NOW()
  WHERE id = p_run_id AND status = 'active' AND current_node_key = p_node_key
    AND block_state = p_expected
  RETURNING account_id INTO v_account;
  IF v_account IS NULL THEN RETURN FALSE; END IF;
  UPDATE flow_jobs SET status = 'canceled', finished_at = NOW()
  WHERE flow_run_id = p_run_id AND status = 'pending';
  INSERT INTO flow_jobs (account_id, flow_run_id, node_key, run_at, block_state)
  VALUES (v_account, p_run_id, p_node_key, p_run_at, p_state);
  RETURN TRUE;
END $$;

-- ============================================================
-- Links dos botões
-- ============================================================
CREATE TABLE IF NOT EXISTS public.flow_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- What goes in the address people receive.
  code TEXT NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Kept when the flow is deleted: people still have the message.
  flow_id UUID REFERENCES public.flows(id) ON DELETE SET NULL,
  button_id TEXT NOT NULL,
  url TEXT NOT NULL CHECK (url ~* '^https?://'),
  clicks INTEGER NOT NULL DEFAULT 0,
  last_click_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_links_button
  ON public.flow_links(flow_id, button_id, md5(url));
CREATE INDEX IF NOT EXISTS idx_flow_links_account ON public.flow_links(account_id);
ALTER TABLE public.flow_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_links_select ON public.flow_links;
CREATE POLICY flow_links_select ON public.flow_links FOR SELECT
  USING (public.is_account_member(account_id));
REVOKE ALL ON public.flow_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.flow_links TO authenticated;
GRANT ALL ON public.flow_links TO service_role;

-- The code of a button, always the same for the same address.
CREATE OR REPLACE FUNCTION public.ensure_flow_link(
  p_account_id UUID, p_flow_id UUID, p_button_id TEXT, p_url TEXT
) RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code TEXT;
BEGIN
  PERFORM 1 FROM flows WHERE id = p_flow_id AND account_id = p_account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'flow_not_found'; END IF;
  INSERT INTO flow_links (account_id, flow_id, button_id, url)
  VALUES (p_account_id, p_flow_id, p_button_id, p_url)
  ON CONFLICT (flow_id, button_id, md5(url)) DO NOTHING;
  SELECT code INTO v_code FROM flow_links
  WHERE flow_id = p_flow_id AND button_id = p_button_id AND md5(url) = md5(p_url);
  RETURN v_code;
END $$;

-- Where the link leads, counting the click when a person opened it.
CREATE OR REPLACE FUNCTION public.open_flow_link(p_code TEXT, p_count BOOLEAN)
RETURNS TEXT LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE flow_links
  SET clicks = clicks + CASE WHEN p_count THEN 1 ELSE 0 END,
      last_click_at = CASE WHEN p_count THEN NOW() ELSE last_click_at END
  WHERE code = p_code
  RETURNING url;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'schedule_flow_question(uuid, text, text, text, timestamptz)',
    'ensure_flow_link(uuid, uuid, text, text)',
    'open_flow_link(text, boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- ============================================================
-- Áudio
-- ============================================================
UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
  SELECT DISTINCT unnest(allowed_mime_types || ARRAY[
    'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/amr', 'audio/wav', 'audio/x-wav',
    'video/quicktime', 'video/webm', 'video/ogg', 'video/x-msvideo'
  ])
)
WHERE id = 'flow-media' AND allowed_mime_types IS NOT NULL;

NOTIFY pgrst, 'reload schema';
