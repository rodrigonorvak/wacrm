-- Convite da equipe: link de uso único para a pessoa criar a própria senha.
-- Server-only (service role): RLS is on with no policies.

CREATE TABLE IF NOT EXISTS public.team_invites (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  system TEXT NOT NULL CHECK (system IN ('crm', 'panel')),
  phone TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  token_enc TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  send_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.team_invites TO service_role;
