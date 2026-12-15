-- Notificações no celular (app Malybo CRM): aviso a cada lead novo.

-- Segredos do servidor (chaves VAPID e a senha do aviso do banco).
-- Só o service role lê: RLS ligado e nenhuma política.
CREATE TABLE IF NOT EXISTS public.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_secrets FROM anon, authenticated;

-- Um aparelho que aceitou receber notificações.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_subscriptions_account_idx ON public.push_subscriptions (account_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscriptions_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_own ON public.push_subscriptions
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Cada lead avisa uma vez só.
CREATE TABLE IF NOT EXISTS public.push_deal_notices (
  deal_id uuid PRIMARY KEY REFERENCES public.deals(id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.push_deal_notices ENABLE ROW LEVEL SECURITY;

-- Lead novo → o banco chama o CRM, que manda o push para os aparelhos.
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE OR REPLACE FUNCTION public.notify_new_deal_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
BEGIN
  SELECT value INTO v_secret FROM public.app_secrets WHERE key = 'push_hook_secret';
  IF v_secret IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM net.http_post(
    url := 'https://crm.malybo.com.br/api/push/new-deal',
    body := jsonb_build_object('deal_id', NEW.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 10000
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- O aviso nunca pode impedir o lead de ser criado.
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_new_deal_push() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_notify_new_deal_push ON public.deals;
CREATE TRIGGER deals_notify_new_deal_push
  AFTER INSERT ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.notify_new_deal_push();
