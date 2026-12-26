-- 118: histórico do WhatsApp enviado pela Meta ao conectar um número do celular.
--
--   1. Fila: a Meta envia o histórico uma única vez, então ele é guardado antes
--      de responder a ela e gravado depois, com novas tentativas.
--   2. Gravação de uma conversa inteira de uma vez, sem repetir mensagens.
--   3. Nome dos contatos salvos no celular, só para quem já está no CRM.
--   4. Andamento na conexão do WhatsApp.
--
-- Pode rodar mais de uma vez.

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS history_progress SMALLINT,
  ADD COLUMN IF NOT EXISTS history_error TEXT;

-- ============================================================
-- 1. Fila (só o servidor lê: guarda conversas até serem gravadas)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.whatsapp_history_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  phone_number_id TEXT NOT NULL,
  -- history: conversas. media: arquivo de uma mensagem do histórico.
  -- contacts: nomes salvos no celular.
  kind TEXT NOT NULL CHECK (kind IN ('history', 'media', 'contacts')),
  event_key TEXT NOT NULL,
  -- Erased as soon as it is saved.
  payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  imported INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, phone_number_id, event_key)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_history_due
  ON public.whatsapp_history_events(next_attempt_at) WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_whatsapp_history_created
  ON public.whatsapp_history_events(created_at);
ALTER TABLE public.whatsapp_history_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_history_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_history_events TO service_role;

-- Takes due notices, one per company in turn, conversations before files.
-- Notices locked for 5+ minutes belong to a worker that died.
CREATE OR REPLACE FUNCTION public.claim_whatsapp_history(p_limit INTEGER DEFAULT 1)
RETURNS SETOF public.whatsapp_history_events
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH due AS (
    SELECT e.id, e.created_at, (e.kind <> 'history') AS later,
           ROW_NUMBER() OVER (
             PARTITION BY e.account_id ORDER BY (e.kind <> 'history'), e.created_at, e.id) AS turn
    FROM whatsapp_history_events e
    WHERE (e.status = 'pending' AND e.next_attempt_at <= NOW())
       OR (e.status = 'running' AND e.locked_at < NOW() - INTERVAL '5 minutes')
  ), picked AS (
    SELECT e.id FROM whatsapp_history_events e JOIN due ON due.id = e.id
    WHERE (e.status = 'pending' AND e.next_attempt_at <= NOW())
       OR (e.status = 'running' AND e.locked_at < NOW() - INTERVAL '5 minutes')
    ORDER BY due.turn, due.later, due.created_at
    LIMIT GREATEST(1, LEAST(p_limit, 20))
    FOR UPDATE OF e SKIP LOCKED
  )
  UPDATE whatsapp_history_events e
  SET status = 'running', locked_at = NOW(), attempts = e.attempts + 1
  FROM picked WHERE e.id = picked.id
  RETURNING e.*;
$$;

-- ============================================================
-- 2. Gravação de uma conversa
-- ============================================================
-- p_messages: [{id, from_customer, type, text, at, status}]. Nothing here is a
-- new message: no unread mark, no automation, and dates are the original ones.
-- Returns how many messages were new.
CREATE OR REPLACE FUNCTION public.import_whatsapp_thread(
  p_account_id UUID, p_phone TEXT, p_name TEXT, p_messages JSONB
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_owner UUID;
  v_contact UUID;
  v_conversation UUID;
  v_first TIMESTAMPTZ;
  v_count INTEGER;
BEGIN
  IF length(v_phone) < 8 THEN RAISE EXCEPTION 'invalid_phone'; END IF;
  SELECT MIN((m->>'at')::timestamptz) INTO v_first FROM jsonb_array_elements(p_messages) m;
  IF v_first IS NULL THEN RETURN 0; END IF;
  SELECT a.owner_user_id INTO v_owner FROM accounts a WHERE a.id = p_account_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'account_not_found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account_id || ':' || right(v_phone, 8), 0));

  -- The same number, or the same number with and without the extra 9 (the
  -- country and the area code must match).
  SELECT c.id INTO v_contact FROM contacts c
  WHERE c.account_id = p_account_id
    AND (c.phone_normalized = v_phone
      OR (length(v_phone) >= 12 AND length(c.phone_normalized) >= 12
          AND right(c.phone_normalized, 8) = right(v_phone, 8)
          AND left(c.phone_normalized, 4) = left(v_phone, 4)))
  ORDER BY (c.phone_normalized = v_phone) DESC, c.created_at LIMIT 1;

  IF v_contact IS NULL THEN
    INSERT INTO contacts (account_id, user_id, phone, name, lead_source, created_at)
    VALUES (p_account_id, v_owner, v_phone, COALESCE(NULLIF(trim(p_name), ''), v_phone), 'whatsapp', v_first)
    ON CONFLICT (account_id, phone_normalized) WHERE phone_normalized <> '' DO NOTHING
    RETURNING id INTO v_contact;
    IF v_contact IS NULL THEN
      SELECT c.id INTO STRICT v_contact FROM contacts c
      WHERE c.account_id = p_account_id AND c.phone_normalized = v_phone;
    END IF;
  END IF;

  INSERT INTO conversations (account_id, user_id, contact_id, channel, created_at)
  VALUES (p_account_id, v_owner, v_contact, 'whatsapp', v_first)
  ON CONFLICT (account_id, contact_id, channel) DO NOTHING;
  SELECT c.id INTO STRICT v_conversation FROM conversations c
  WHERE c.account_id = p_account_id AND c.contact_id = v_contact AND c.channel = 'whatsapp';

  WITH added AS (
    INSERT INTO messages (
      conversation_id, sender_type, sent_from_phone, content_type, content_text, message_id, status, created_at)
    SELECT DISTINCT ON (m->>'id')
           v_conversation,
           CASE WHEN (m->>'from_customer')::boolean THEN 'customer' ELSE 'agent' END,
           NOT (m->>'from_customer')::boolean,
           m->>'type', m->>'text', m->>'id', m->>'status', (m->>'at')::timestamptz
    FROM jsonb_array_elements(p_messages) m
    ORDER BY m->>'id'
    ON CONFLICT (conversation_id, message_id) DO NOTHING
    RETURNING 1
  ) SELECT COUNT(*) INTO v_count FROM added;

  UPDATE conversations c
  SET last_message_text = l.content_text, last_message_at = l.created_at
  FROM (
    SELECT m.content_text, m.created_at FROM messages m
    WHERE m.conversation_id = v_conversation ORDER BY m.created_at DESC, m.id LIMIT 1
  ) l
  WHERE c.id = v_conversation
    AND (c.last_message_at IS NULL OR c.last_message_at < l.created_at);
  RETURN v_count;
END $$;

-- ============================================================
-- 3. Nomes salvos no celular
-- ============================================================
-- The address book has people who are not clients: nobody is created here, and
-- only a contact still shown by its number receives a name.
CREATE OR REPLACE FUNCTION public.name_whatsapp_contacts(p_account_id UUID, p_contacts JSONB)
RETURNS INTEGER LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH named AS (
    UPDATE contacts c SET name = n.name
    FROM (
      SELECT DISTINCT ON (phone) phone, name FROM (
        SELECT regexp_replace(COALESCE(x->>'phone', ''), '\D', '', 'g') AS phone,
               left(trim(x->>'name'), 200) AS name
        FROM jsonb_array_elements(p_contacts) x
      ) y WHERE length(phone) >= 8 AND name <> ''
      ORDER BY phone, name
    ) n
    WHERE c.account_id = p_account_id
      AND regexp_replace(COALESCE(c.name, ''), '\D', '', 'g') = c.phone_normalized
      AND c.name !~ '[[:alpha:]]'
      AND (c.phone_normalized = n.phone
        OR (length(n.phone) >= 12 AND length(c.phone_normalized) >= 12
            AND right(c.phone_normalized, 8) = right(n.phone, 8)
            AND left(c.phone_normalized, 4) = left(n.phone, 4)))
    RETURNING 1
  ) SELECT COUNT(*)::INTEGER FROM named;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'claim_whatsapp_history(integer)',
    'import_whatsapp_thread(uuid, text, text, jsonb)',
    'name_whatsapp_contacts(uuid, jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- What failed keeps its content for 30 days, because Meta does not send it
-- again. The site is only called when something was left behind.
SELECT cron.schedule('whatsapp-history', '* * * * *', $$
  DELETE FROM public.whatsapp_history_events
  WHERE created_at < NOW() - CASE WHEN status = 'done' THEN INTERVAL '7 days' ELSE INTERVAL '30 days' END;
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/channels/history',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
  WHERE EXISTS (
    SELECT 1 FROM public.whatsapp_history_events
    WHERE (status = 'pending' AND next_attempt_at <= NOW())
       OR (status = 'running' AND locked_at < NOW() - INTERVAL '5 minutes'));
$$);

NOTIFY pgrst, 'reload schema';
