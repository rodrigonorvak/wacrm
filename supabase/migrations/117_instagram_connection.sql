-- 117: conexão do Instagram e mensagens diretas na Caixa de Entrada (etapa B).
--
--   1. Uma conexão por empresa e canal; a mesma conta não entra em duas empresas.
--   2. Quem é o contato em cada canal, já que no Instagram não há telefone.
--   3. Fila dos avisos da Meta: não repete, tenta de novo e apaga o conteúdo.
--   4. Uma conversa por contato em cada canal.
--
-- Pode rodar mais de uma vez.

ALTER TABLE public.platform_meta_apps
  ADD COLUMN IF NOT EXISTS instagram_config_id TEXT;

-- ============================================================
-- 1. Conexões (só o servidor lê: guardam o token criptografado)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.channel_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'messenger')),
  platform_app_id UUID NOT NULL REFERENCES public.platform_meta_apps(id) ON DELETE CASCADE,
  config_id TEXT NOT NULL,
  -- choosing: falta escolher a conta. error: a Meta não aceitou ligar os avisos.
  -- reconnect: o acesso venceu ou foi retirado.
  status TEXT NOT NULL DEFAULT 'choosing'
    CHECK (status IN ('choosing', 'connected', 'error', 'reconnect')),
  external_account_id TEXT,
  username TEXT,
  business_id TEXT,
  access_token_enc TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  last_error TEXT,
  last_event_at TIMESTAMPTZ,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, channel),
  CHECK (status = 'choosing' OR external_account_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_connections_external
  ON public.channel_connections(channel, external_account_id)
  WHERE external_account_id IS NOT NULL;
ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.channel_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.channel_connections TO service_role;

-- ============================================================
-- 2. Identidade do contato em cada canal
-- ============================================================
CREATE TABLE IF NOT EXISTS public.contact_channel_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'messenger')),
  -- The id of a person is only valid for the business account that got it.
  external_account_id TEXT NOT NULL,
  external_user_id TEXT NOT NULL,
  username TEXT,
  last_inbound_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, channel, external_account_id, external_user_id)
);
CREATE INDEX IF NOT EXISTS idx_channel_identities_contact
  ON public.contact_channel_identities(contact_id);
ALTER TABLE public.contact_channel_identities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_identities_select ON public.contact_channel_identities;
CREATE POLICY channel_identities_select ON public.contact_channel_identities FOR SELECT
  USING (public.is_account_member(account_id));
REVOKE ALL ON public.contact_channel_identities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contact_channel_identities TO authenticated;
GRANT ALL ON public.contact_channel_identities TO service_role;

-- ============================================================
-- 3. Fila dos avisos
-- ============================================================
CREATE TABLE IF NOT EXISTS public.channel_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  -- Erased as soon as the event is handled.
  payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (connection_id, event_key)
);
CREATE INDEX IF NOT EXISTS idx_channel_events_due
  ON public.channel_events(next_attempt_at) WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS idx_channel_events_created ON public.channel_events(created_at);
ALTER TABLE public.channel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.channel_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.channel_events TO service_role;

-- Takes due events, one per company in turn. Events locked for 5+ minutes
-- belong to a worker that died.
CREATE OR REPLACE FUNCTION public.claim_channel_events(p_limit INTEGER DEFAULT 10)
RETURNS SETOF public.channel_events LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH due AS (
    SELECT e.id, e.created_at,
           ROW_NUMBER() OVER (PARTITION BY e.account_id ORDER BY e.created_at, e.id) AS turn
    FROM channel_events e
    WHERE (e.status = 'pending' AND e.next_attempt_at <= NOW())
       OR (e.status = 'running' AND e.locked_at < NOW() - INTERVAL '5 minutes')
  ), picked AS (
    SELECT e.id FROM channel_events e JOIN due ON due.id = e.id
    WHERE (e.status = 'pending' AND e.next_attempt_at <= NOW())
       OR (e.status = 'running' AND e.locked_at < NOW() - INTERVAL '5 minutes')
    ORDER BY due.turn, due.created_at
    LIMIT GREATEST(1, LEAST(p_limit, 50))
    FOR UPDATE OF e SKIP LOCKED
  )
  UPDATE channel_events e
  SET status = 'running', locked_at = NOW(), attempts = e.attempts + 1
  FROM picked WHERE e.id = picked.id
  RETURNING e.*;
$$;

-- ============================================================
-- 4. Uma conversa por contato em cada canal
-- ============================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_account_contact_channel
  ON public.conversations(account_id, contact_id, channel);
DROP INDEX IF EXISTS public.idx_conversations_account_contact;

-- Finds or opens the contact and the conversation of a person in a channel, in
-- one step: two messages arriving together never create two contacts.
CREATE OR REPLACE FUNCTION public.ensure_channel_conversation(
  p_account_id UUID, p_channel TEXT, p_external_account_id TEXT, p_external_user_id TEXT,
  p_username TEXT, p_name TEXT, p_inbound_at TIMESTAMPTZ
) RETURNS TABLE (contact_id UUID, conversation_id UUID, conversation_status TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_owner UUID;
  v_contact UUID;
  v_known_username TEXT;
  v_conversation UUID;
  v_status TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(
    concat_ws(':', p_account_id, p_channel, p_external_account_id, p_external_user_id), 0));
  SELECT a.owner_user_id INTO v_owner FROM accounts a WHERE a.id = p_account_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'account_not_found'; END IF;

  SELECT i.contact_id, i.username INTO v_contact, v_known_username
  FROM contact_channel_identities i
  WHERE i.account_id = p_account_id AND i.channel = p_channel
    AND i.external_account_id = p_external_account_id
    AND i.external_user_id = p_external_user_id;

  IF v_contact IS NULL THEN
    INSERT INTO contacts (account_id, user_id, name, lead_source)
    VALUES (p_account_id, v_owner,
            COALESCE(NULLIF(p_name, ''), NULLIF(p_username, ''), 'Contato do Instagram'), p_channel)
    RETURNING id INTO v_contact;
    INSERT INTO contact_channel_identities (
      account_id, contact_id, channel, external_account_id, external_user_id, username, last_inbound_at)
    VALUES (p_account_id, v_contact, p_channel, p_external_account_id, p_external_user_id,
            NULLIF(p_username, ''), p_inbound_at);
  ELSE
    UPDATE contact_channel_identities i
    SET username = COALESCE(NULLIF(p_username, ''), i.username),
        last_inbound_at = GREATEST(i.last_inbound_at, p_inbound_at)
    WHERE i.account_id = p_account_id AND i.channel = p_channel
      AND i.external_account_id = p_external_account_id
      AND i.external_user_id = p_external_user_id;
    -- The profile was not available in the first message. A name the team
    -- typed is never replaced.
    IF v_known_username IS NULL AND NULLIF(p_username, '') IS NOT NULL THEN
      UPDATE contacts c SET name = COALESCE(NULLIF(p_name, ''), p_username)
      WHERE c.id = v_contact AND c.name = 'Contato do Instagram';
    END IF;
  END IF;

  INSERT INTO conversations (account_id, user_id, contact_id, channel)
  VALUES (p_account_id, v_owner, v_contact, p_channel)
  ON CONFLICT (account_id, contact_id, channel) DO NOTHING;
  SELECT c.id, c.status INTO v_conversation, v_status FROM conversations c
  WHERE c.account_id = p_account_id AND c.contact_id = v_contact AND c.channel = p_channel;

  RETURN QUERY SELECT v_contact, v_conversation, v_status;
END $$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'claim_channel_events(integer)',
    'ensure_channel_conversation(uuid, text, text, text, text, text, timestamptz)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;

-- Meta repeats a notice for up to 36 hours, so the keys stay for 7 days. The
-- site is only called when something was left behind.
SELECT cron.schedule('channel-events', '* * * * *', $$
  DELETE FROM public.channel_events WHERE created_at < NOW() - INTERVAL '7 days';
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/channels/events',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
  WHERE EXISTS (
    SELECT 1 FROM public.channel_events
    WHERE (status = 'pending' AND next_attempt_at <= NOW())
       OR (status = 'running' AND locked_at < NOW() - INTERVAL '5 minutes'));
$$);

NOTIFY pgrst, 'reload schema';
