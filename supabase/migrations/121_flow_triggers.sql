-- 121: vários gatilhos no mesmo fluxo e os gatilhos novos do Instagram.
--
-- `triggers` guarda a lista: [{ id, type, config, name? }]. As colunas
-- trigger_type e trigger_config continuam com o primeiro da lista. Lista vazia
-- = fluxo salvo antes desta migração, que vale por essas duas colunas.
--
-- Só acrescenta. Pode rodar mais de uma vez.

ALTER TABLE public.flows
  ADD COLUMN IF NOT EXISTS triggers JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.flow_versions
  ADD COLUMN IF NOT EXISTS triggers JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_triggers_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_triggers_check CHECK (jsonb_typeof(triggers) = 'array');

ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword', 'first_inbound_message', 'instagram_comment', 'instagram_story_reply',
    'instagram_live_comment', 'instagram_ref_link', 'instagram_ad', 'manual'
  ));

-- The new argument has a default, so the version of the site that is live while
-- this runs keeps publishing.
DROP FUNCTION IF EXISTS public.publish_flow_version(uuid, uuid, uuid, text, text, jsonb, text, jsonb, jsonb);
CREATE OR REPLACE FUNCTION public.publish_flow_version(
  p_account_id UUID, p_flow_id UUID, p_user_id UUID, p_name TEXT,
  p_trigger_type TEXT, p_trigger_config JSONB, p_entry_node_id TEXT,
  p_fallback_policy JSONB, p_nodes JSONB, p_triggers JSONB DEFAULT '[]'::jsonb
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM 1 FROM flows WHERE id = p_flow_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'flow_not_found'; END IF;
  INSERT INTO flow_versions (flow_id, account_id, version_number, name, trigger_type,
    trigger_config, triggers, entry_node_id, fallback_policy, nodes, published_by)
  SELECT p_flow_id, p_account_id, COALESCE(MAX(version_number), 0) + 1, p_name,
    p_trigger_type, p_trigger_config, p_triggers, p_entry_node_id, p_fallback_policy, p_nodes, p_user_id
  FROM flow_versions WHERE flow_id = p_flow_id
  RETURNING id INTO v_id;
  UPDATE flows SET status = 'active', published_version_id = v_id,
    has_unpublished_changes = FALSE, updated_at = NOW()
  WHERE id = p_flow_id;
  RETURN v_id;
END $$;

-- "Próxima publicação": writes down the post that turned out to be the next one,
-- both in what is live and in the draft.
CREATE OR REPLACE FUNCTION public.set_flow_next_post(
  p_account_id UUID, p_flow_id UUID, p_trigger_id TEXT, p_post JSONB
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE flow_versions v SET triggers = (
    SELECT jsonb_agg(CASE
      WHEN t->>'id' = p_trigger_id AND t->'config'->>'posts' = 'next'
      THEN jsonb_set(t, '{config,media}', jsonb_build_array(p_post)) ELSE t END ORDER BY ord)
    FROM jsonb_array_elements(v.triggers) WITH ORDINALITY AS x(t, ord))
  FROM flows f
  WHERE f.id = p_flow_id AND f.account_id = p_account_id
    AND v.id = f.published_version_id AND v.triggers <> '[]'::jsonb;
  UPDATE flows f SET triggers = (
    SELECT jsonb_agg(CASE
      WHEN t->>'id' = p_trigger_id AND t->'config'->>'posts' = 'next'
      THEN jsonb_set(t, '{config,media}', jsonb_build_array(p_post)) ELSE t END ORDER BY ord)
    FROM jsonb_array_elements(f.triggers) WITH ORDINALITY AS x(t, ord))
  WHERE f.id = p_flow_id AND f.account_id = p_account_id AND f.triggers <> '[]'::jsonb;
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'publish_flow_version(uuid, uuid, uuid, text, text, jsonb, text, jsonb, jsonb, jsonb)',
    'set_flow_next_post(uuid, uuid, text, jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- Same schedule as 120, now for a comment trigger anywhere in the list.
SELECT cron.schedule('instagram-comments', '* * * * *', $$
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/channels/comments',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
  WHERE EXISTS (
    SELECT 1 FROM public.flows f
    JOIN public.flow_versions v ON v.id = f.published_version_id
    WHERE f.status = 'active'
      AND (v.triggers @> '[{"type":"instagram_comment"}]'::jsonb
        OR (v.triggers = '[]'::jsonb AND v.trigger_type = 'instagram_comment')));
$$);

NOTIFY pgrst, 'reload schema';
