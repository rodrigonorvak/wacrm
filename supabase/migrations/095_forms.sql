-- Formulários: criados dentro do CRM, publicados em crm.malybo.com.br/<slug>.
-- Cada envio vira contato + card no funil escolhido (novo ou existente),
-- com as respostas ligadas aos campos do lead.

CREATE TABLE IF NOT EXISTS public.forms (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 60),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- Rascunho em edição; o que está no ar fica em published_fields.
  fields           jsonb NOT NULL DEFAULT '[]'::jsonb,
  published_fields jsonb,
  theme            jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings         jsonb NOT NULL DEFAULT '{}'::jsonb,
  pipeline_id      uuid REFERENCES public.pipelines(id) ON DELETE SET NULL,
  stage_id         uuid REFERENCES public.pipeline_stages(id) ON DELETE SET NULL,
  response_count   integer NOT NULL DEFAULT 0,
  published_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_forms_account ON public.forms(account_id, updated_at DESC);

ALTER TABLE public.forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS forms_select ON public.forms;
CREATE POLICY forms_select ON public.forms FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS forms_write ON public.forms;
CREATE POLICY forms_write ON public.forms FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

CREATE TABLE IF NOT EXISTS public.form_responses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id     uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  account_id  uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  answers     jsonb NOT NULL DEFAULT '{}'::jsonb,
  tracking    jsonb NOT NULL DEFAULT '{}'::jsonb,
  contact_id  uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id     uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_form_responses_form ON public.form_responses(form_id, created_at DESC);

ALTER TABLE public.form_responses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS form_responses_select ON public.form_responses;
CREATE POLICY form_responses_select ON public.form_responses FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS form_responses_delete ON public.form_responses;
CREATE POLICY form_responses_delete ON public.form_responses FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- Envios entram pelo servidor (chave de serviço); ninguém insere direto.

-- Contador de respostas (chamado pelo servidor a cada envio).
CREATE OR REPLACE FUNCTION public.increment_form_response_count(p_form_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.forms SET response_count = response_count + 1 WHERE id = p_form_id;
$$;

REVOKE ALL ON FUNCTION public.increment_form_response_count(uuid) FROM PUBLIC, anon, authenticated;

-- Imagens dos formulários (logotipo, fundo, mídia das perguntas): públicas
-- para leitura, gravação só por membros da conta na pasta da conta.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('form-media', 'form-media', TRUE, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Form media is publicly readable" ON storage.objects;
CREATE POLICY "Form media is publicly readable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'form-media');

DROP POLICY IF EXISTS "Account members can upload form media" ON storage.objects;
CREATE POLICY "Account members can upload form media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'form-media'
    AND public.is_account_member(((storage.foldername(name))[1])::uuid, 'agent')
  );

DROP POLICY IF EXISTS "Account members can delete form media" ON storage.objects;
CREATE POLICY "Account members can delete form media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'form-media'
    AND public.is_account_member(((storage.foldername(name))[1])::uuid, 'agent')
  );
