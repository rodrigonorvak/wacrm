-- 122: fluxos que começam por um evento do contato: contato novo, campo
-- alterado, etiqueta atribuída ou removida e uma data.
--
-- Quem percebe o evento é o banco, porque contatos são gravados por muitos
-- caminhos (tela, importação, formulários, webhooks, API). Só entra na fila o
-- que algum fluxo no ar está esperando; o site esvazia a fila a cada minuto.
--
-- Só acrescenta. Pode rodar mais de uma vez.

ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword', 'first_inbound_message', 'instagram_comment', 'instagram_story_reply',
    'instagram_live_comment', 'instagram_ref_link', 'instagram_ad',
    'contact_created', 'custom_field_changed', 'system_field_changed',
    'tag_added', 'tag_removed', 'contact_date', 'manual'
  ));

CREATE TABLE IF NOT EXISTS public.flow_contact_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES public.flows(id) ON DELETE CASCADE,
  -- The trigger type.
  kind TEXT NOT NULL,
  -- The field, the tag or, for a date, the day it was due.
  ref TEXT NOT NULL DEFAULT '',
  -- Only for dates: each date trigger counts on its own.
  trigger_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'skipped', 'failed')),
  -- Why it did not start.
  reason TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
-- The same change twice before the flow starts counts once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_contact_events_pending
  ON public.flow_contact_events (flow_id, contact_id, kind, ref)
  WHERE status = 'pending' AND kind <> 'contact_date';
-- A date starts the flow once, even if the trigger is edited that day.
CREATE UNIQUE INDEX IF NOT EXISTS idx_flow_contact_events_date
  ON public.flow_contact_events (flow_id, contact_id, trigger_id, ref)
  WHERE kind = 'contact_date';
CREATE INDEX IF NOT EXISTS idx_flow_contact_events_due
  ON public.flow_contact_events (run_at) WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_flow_contact_events_contact
  ON public.flow_contact_events (contact_id, flow_id);
ALTER TABLE public.flow_contact_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.flow_contact_events FROM anon, authenticated;
GRANT ALL ON public.flow_contact_events TO service_role;

-- Never stops the write that caused it.
CREATE OR REPLACE FUNCTION public.queue_contact_event(
  p_account_id UUID, p_contact_id UUID, p_kind TEXT, p_ref TEXT DEFAULT ''
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO flow_contact_events (account_id, contact_id, flow_id, kind, ref)
  SELECT p_account_id, p_contact_id, f.id, p_kind, p_ref
  FROM flows f JOIN flow_versions v ON v.id = f.published_version_id
  WHERE f.account_id = p_account_id AND f.status = 'active'
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v.triggers) t
      WHERE t->>'type' = p_kind AND CASE p_kind
        WHEN 'custom_field_changed' THEN t->'config'->>'field_id' = p_ref
        WHEN 'system_field_changed' THEN t->'config'->>'field' = p_ref
        WHEN 'tag_added' THEN t->'config'->>'tags' IS DISTINCT FROM 'chosen' OR t->'config'->'tag_ids' ? p_ref
        WHEN 'tag_removed' THEN t->'config'->>'tags' IS DISTINCT FROM 'chosen' OR t->'config'->'tag_ids' ? p_ref
        ELSE TRUE END)
  ON CONFLICT DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'queue_contact_event: %', SQLERRM;
END $$;

CREATE OR REPLACE FUNCTION public.on_contact_event() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM queue_contact_event(NEW.account_id, NEW.id, 'contact_created');
    RETURN NULL;
  END IF;
  IF COALESCE(TRIM(OLD.name), '') <> COALESCE(TRIM(NEW.name), '') THEN
    PERFORM queue_contact_event(NEW.account_id, NEW.id, 'system_field_changed', 'name');
  END IF;
  IF COALESCE(TRIM(OLD.phone), '') <> COALESCE(TRIM(NEW.phone), '') THEN
    PERFORM queue_contact_event(NEW.account_id, NEW.id, 'system_field_changed', 'phone');
  END IF;
  IF COALESCE(TRIM(OLD.email), '') <> COALESCE(TRIM(NEW.email), '') THEN
    PERFORM queue_contact_event(NEW.account_id, NEW.id, 'system_field_changed', 'email');
  END IF;
  IF COALESCE(TRIM(OLD.company), '') <> COALESCE(TRIM(NEW.company), '') THEN
    PERFORM queue_contact_event(NEW.account_id, NEW.id, 'system_field_changed', 'company');
  END IF;
  RETURN NULL;
END $$;

-- The joins leave out what disappears because the contact, the tag or the
-- field itself was deleted, and anything that crosses companies.
CREATE OR REPLACE FUNCTION public.on_contact_tag_event() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.contact_tags := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  PERFORM queue_contact_event(c.account_id, c.id,
    CASE WHEN TG_OP = 'DELETE' THEN 'tag_removed' ELSE 'tag_added' END, g.id::text)
  FROM contacts c JOIN tags g ON g.account_id = c.account_id
  WHERE c.id = r.contact_id AND g.id = r.tag_id;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.on_contact_value_event() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.contact_custom_values := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_old TEXT := CASE WHEN TG_OP = 'INSERT' THEN '' ELSE COALESCE(TRIM(OLD.value), '') END;
  v_new TEXT := CASE WHEN TG_OP = 'DELETE' THEN '' ELSE COALESCE(TRIM(NEW.value), '') END;
BEGIN
  IF v_old = v_new THEN RETURN NULL; END IF;
  PERFORM queue_contact_event(c.account_id, c.id, 'custom_field_changed', d.id::text)
  FROM contacts c JOIN custom_fields d ON d.account_id = c.account_id
  WHERE c.id = r.contact_id AND d.id = r.custom_field_id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS flow_contact_event ON public.contacts;
CREATE TRIGGER flow_contact_event AFTER INSERT OR UPDATE OF name, phone, email, company ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.on_contact_event();
DROP TRIGGER IF EXISTS flow_contact_tag_event ON public.contact_tags;
CREATE TRIGGER flow_contact_tag_event AFTER INSERT OR DELETE ON public.contact_tags
  FOR EACH ROW EXECUTE FUNCTION public.on_contact_tag_event();
DROP TRIGGER IF EXISTS flow_contact_value_event ON public.contact_custom_values;
CREATE TRIGGER flow_contact_value_event AFTER INSERT OR UPDATE OF value OR DELETE ON public.contact_custom_values
  FOR EACH ROW EXECUTE FUNCTION public.on_contact_value_event();

-- Who has a date trigger due now, in Brasília time. A trigger is due for two
-- hours, so a short stop of the scheduler loses nobody, and never for a time
-- that had already passed when the flow was published.
CREATE OR REPLACE FUNCTION public.queue_flow_dates(p_now TIMESTAMPTZ DEFAULT NOW())
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD; cfg JSONB; v_day DATE; v_due TIMESTAMPTZ; v_target DATE;
  v_yearly BOOLEAN; v_days TEXT; v_match TEXT; v_total INTEGER := 0; v_count INTEGER;
  tz CONSTANT TEXT := 'America/Sao_Paulo';
BEGIN
  FOR r IN
    SELECT f.id AS flow_id, f.account_id, v.published_at, t
    FROM flows f JOIN flow_versions v ON v.id = f.published_version_id
    CROSS JOIN LATERAL jsonb_array_elements(v.triggers) t
    WHERE f.status = 'active' AND v.triggers @> '[{"type":"contact_date"}]'::jsonb
      AND t->>'type' = 'contact_date'
  LOOP
    BEGIN
      cfg := r.t->'config';
      FOREACH v_day IN ARRAY ARRAY[(p_now AT TIME ZONE tz)::date, (p_now AT TIME ZONE tz)::date - 1] LOOP
        v_due := (v_day + (cfg->>'time')::time) AT TIME ZONE tz;
        CONTINUE WHEN p_now < v_due OR p_now >= v_due + INTERVAL '2 hours'
          OR v_due < r.published_at - INTERVAL '2 minutes';
        v_target := v_day + (cfg->>'days')::int * CASE cfg->>'when' WHEN 'before' THEN 1 ELSE -1 END;
        v_yearly := COALESCE((cfg->>'yearly')::boolean, FALSE);
        -- Who was born on 29/02 counts on 28/02 when the year has no 29/02.
        v_days := EXTRACT(DAY FROM v_target)::text;
        IF v_yearly AND TO_CHAR(v_target, 'MM-DD') = '02-28' AND TO_CHAR(v_target + 1, 'MM-DD') = '03-01' THEN
          v_days := '(28|29)';
        END IF;
        -- 05/03/1990, 5-3-1990, 05/03 (only when it repeats) and 1990-03-05.
        v_match := CASE WHEN v_yearly
          THEN '^0?' || v_days || '[/.-]0?' || EXTRACT(MONTH FROM v_target) || '([/.-](\d{4}|\d{2}))?(\s|$)'
            || '|^\d{4}-0?' || EXTRACT(MONTH FROM v_target) || '-0?' || v_days || '(\D|$)'
          ELSE '^0?' || v_days || '[/.-]0?' || EXTRACT(MONTH FROM v_target) || '[/.-]('
            || TO_CHAR(v_target, 'YYYY') || '|' || TO_CHAR(v_target, 'YY') || ')(\D|$)'
            || '|^' || TO_CHAR(v_target, 'YYYY') || '-0?' || EXTRACT(MONTH FROM v_target) || '-0?' || v_days || '(\D|$)'
          END;
        INSERT INTO flow_contact_events (account_id, contact_id, flow_id, kind, ref, trigger_id)
        SELECT r.account_id, c.id, r.flow_id, 'contact_date', v_day::text, r.t->>'id'
        FROM contacts c
        WHERE c.account_id = r.account_id AND CASE
          WHEN cfg->>'source' = 'created_at' THEN
            (c.created_at AT TIME ZONE tz)::date = v_target
            OR (v_yearly AND TO_CHAR(c.created_at AT TIME ZONE tz, 'DD/MM') ~ ('^0?' || v_days || '/0?' || EXTRACT(MONTH FROM v_target) || '$'))
          ELSE EXISTS (
            SELECT 1 FROM contact_custom_values x
            JOIN custom_fields d ON d.id = x.custom_field_id AND d.account_id = r.account_id
            WHERE x.contact_id = c.id AND d.id::text = cfg->>'field_id' AND TRIM(x.value) ~ v_match)
          END
        ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        v_total := v_total + v_count;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      -- One badly saved trigger does not stop the other companies.
      RAISE WARNING 'queue_flow_dates %: %', r.flow_id, SQLERRM;
    END;
  END LOOP;
  RETURN v_total;
END $$;

-- Takes what is due, one company at a time in turns. What was taken and never
-- finished is not repeated: a message may already have gone out.
CREATE OR REPLACE FUNCTION public.claim_contact_events(p_limit INTEGER DEFAULT 10)
RETURNS SETOF public.flow_contact_events LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE flow_contact_events SET status = 'failed', reason = 'interrupted', finished_at = NOW()
  WHERE status = 'running' AND locked_at < NOW() - INTERVAL '10 minutes';
  RETURN QUERY
  WITH due AS (
    SELECT e.id, e.run_at, ROW_NUMBER() OVER (PARTITION BY e.account_id ORDER BY e.run_at) AS turn
    FROM flow_contact_events e WHERE e.status = 'pending' AND e.run_at <= NOW()
  ), picked AS (
    SELECT e.id FROM flow_contact_events e JOIN due ON due.id = e.id
    WHERE e.status = 'pending'
    ORDER BY due.turn, due.run_at
    LIMIT GREATEST(1, LEAST(p_limit, 50))
    FOR UPDATE OF e SKIP LOCKED
  )
  UPDATE flow_contact_events e
  SET status = 'running', locked_at = NOW(), attempts = e.attempts + 1
  FROM picked WHERE e.id = picked.id
  RETURNING e.*;
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'queue_contact_event(uuid, uuid, text, text)', 'on_contact_event()', 'on_contact_tag_event()',
    'on_contact_value_event()', 'queue_flow_dates(timestamptz)', 'claim_contact_events(integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

SELECT cron.schedule('flow-contact-events-cleanup', '20 6 * * *', $$
  DELETE FROM public.flow_contact_events
  WHERE status NOT IN ('pending', 'running') AND created_at < NOW() - INTERVAL '90 days';
$$);

NOTIFY pgrst, 'reload schema';
