-- Monitor de IA: equipe de agentes por conta e o registro do que cada um faz.
-- Estrutura inicial: os agentes ainda não respondem sozinhos; o painel já
-- mostra a equipe, os atendimentos e as decisões assim que forem registrados.

CREATE TABLE IF NOT EXISTS public.ai_agents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name         text NOT NULL,
  role         text NOT NULL CHECK (role IN ('reception', 'sdr', 'consultant', 'closer', 'objections', 'reviewer', 'quality')),
  description  text,
  color        text NOT NULL DEFAULT '#e10073',
  instructions text,
  is_active    boolean NOT NULL DEFAULT false,
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, role)
);

CREATE INDEX IF NOT EXISTS idx_ai_agents_account ON public.ai_agents(account_id, position);

ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_agents_select ON public.ai_agents;
CREATE POLICY ai_agents_select ON public.ai_agents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_agents_write ON public.ai_agents;
CREATE POLICY ai_agents_write ON public.ai_agents FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

CREATE TABLE IF NOT EXISTS public.ai_agent_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  agent_id        uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  contact_id      uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  kind            text NOT NULL CHECK (kind IN ('reply', 'decision', 'handoff', 'stage_move', 'sale')),
  summary         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_events_account_created
  ON public.ai_agent_events(account_id, created_at DESC);

ALTER TABLE public.ai_agent_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_agent_events_select ON public.ai_agent_events;
CREATE POLICY ai_agent_events_select ON public.ai_agent_events FOR SELECT
  USING (is_account_member(account_id));

-- Equipe padrão para cada conta (desligada até ser configurada).
CREATE OR REPLACE FUNCTION public.seed_default_ai_agents(p_account_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.ai_agents (account_id, name, role, description, color, position)
  VALUES
    (p_account_id, 'Recepção',  'reception',  'Recebe o lead, entende o que ele quer e encaminha.', '#3b82f6', 0),
    (p_account_id, 'SDR',       'sdr',        'Qualifica: perfil, momento e orçamento.',            '#06b6d4', 1),
    (p_account_id, 'Consultor', 'consultant', 'Explica a solução e tira dúvidas.',                  '#8b5cf6', 2),
    (p_account_id, 'Closer',    'closer',     'Conduz para a reunião e o fechamento.',              '#22c55e', 3),
    (p_account_id, 'Objeções',  'objections', 'Trata preço, prazo e desconfiança.',                 '#f97316', 4),
    (p_account_id, 'Revisor',   'reviewer',   'Confere a resposta antes de enviar.',                '#eab308', 5),
    (p_account_id, 'Qualidade', 'quality',    'Avalia cada atendimento e dá nota.',                 '#e10073', 6)
  ON CONFLICT (account_id, role) DO NOTHING;
$$;

REVOKE ALL ON FUNCTION public.seed_default_ai_agents(uuid) FROM PUBLIC, anon, authenticated;

SELECT public.seed_default_ai_agents(id) FROM public.accounts;
