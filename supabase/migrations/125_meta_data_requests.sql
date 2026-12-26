-- Pedidos que a Meta manda quando alguém remove o app ou pede a exclusão dos dados.

-- Quem liberou o acesso, no número que a Meta usa para este app.
ALTER TABLE public.channel_connections ADD COLUMN IF NOT EXISTS meta_user_id TEXT;
ALTER TABLE public.meta_ads_connections ADD COLUMN IF NOT EXISTS meta_user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_channel_connections_meta_user
  ON public.channel_connections(meta_user_id) WHERE meta_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_meta_ads_connections_meta_user
  ON public.meta_ads_connections(meta_user_id) WHERE meta_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.meta_data_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('deletion', 'deauthorize')),
  -- Código que a pessoa usa para acompanhar.
  code TEXT NOT NULL UNIQUE,
  -- O mesmo aviso repetido não vira outro pedido.
  request_hash TEXT NOT NULL UNIQUE,
  -- Apagado quando o pedido termina.
  meta_user_id TEXT,
  -- received: nada foi reconhecido, alguém precisa resolver.
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'done')),
  removed_connections INTEGER NOT NULL DEFAULT 0,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
ALTER TABLE public.meta_data_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_data_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.meta_data_requests TO service_role;
