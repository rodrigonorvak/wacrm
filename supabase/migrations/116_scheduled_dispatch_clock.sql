-- 116: relógio do crm.malybo para automações, mensagens agendadas e e-mails.
--
-- Estas rotas exigem senha. Ela é criada e guardada aqui, e o servidor só
-- pergunta se a recebida confere: nada para configurar fora do banco.
-- Pode rodar mais de uma vez; a senha é mantida.

CREATE TABLE IF NOT EXISTS public.cron_secret (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  secret TEXT NOT NULL
);
ALTER TABLE public.cron_secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cron_secret FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO public.cron_secret (secret)
VALUES (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_cron_secret(p_secret TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM cron_secret WHERE secret = p_secret);
$$;
REVOKE ALL ON FUNCTION public.is_cron_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_cron_secret(TEXT) TO service_role;

SELECT cron.schedule('automations', '* * * * *', $$
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/automations/cron',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
$$);
SELECT cron.schedule('email-campaigns', '* * * * *', $$
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/email/campaigns/dispatch',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
$$);

NOTIFY pgrst, 'reload schema';
