-- Mapa de responsabilidades: quem passou cada conta de anúncios, de quem, para quem e quando.
-- Server-only (service role): RLS is on with no policies.

CREATE TABLE IF NOT EXISTS public.platform_ad_account_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad_account_id TEXT NOT NULL REFERENCES public.platform_ad_accounts(ad_account_id) ON DELETE CASCADE,
  from_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  to_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS platform_ad_account_history_changed_idx
  ON public.platform_ad_account_history (changed_at DESC, id DESC);
ALTER TABLE public.platform_ad_account_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_ad_account_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_ad_account_history TO service_role;

-- Hands over the accounts and writes the history together, or does nothing.
-- p_managers goes in the same order as p_accounts; NULL means no manager.
-- Returns the accounts that changed and who had them, to undo.
CREATE OR REPLACE FUNCTION public.assign_platform_ad_accounts(
  p_accounts TEXT[],
  p_managers UUID[],
  p_changed_by UUID
)
RETURNS TABLE (account TEXT, previous UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(cardinality(p_accounts), 0) = 0 OR cardinality(p_accounts) <> cardinality(p_managers) THEN
    RAISE EXCEPTION 'invalid_moves';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_managers) AS m(id)
    WHERE m.id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.platform_admins a
      WHERE a.user_id = m.id AND a.role::TEXT = 'collaborator' AND a.active AND 'ads' = ANY (a.areas)
    )
  ) THEN
    RAISE EXCEPTION 'invalid_manager';
  END IF;

  RETURN QUERY
  WITH wanted AS (
    SELECT DISTINCT ON (w.id) w.id, w.manager
    FROM unnest(p_accounts, p_managers) AS w(id, manager)
    ORDER BY w.id
  ), locked AS (
    SELECT p.ad_account_id AS id, p.manager_user_id AS old_manager, w.manager AS new_manager
    FROM public.platform_ad_accounts p
    JOIN wanted w ON w.id = p.ad_account_id
    ORDER BY p.ad_account_id
    FOR UPDATE OF p
  ), changed AS (
    UPDATE public.platform_ad_accounts p
    SET manager_user_id = l.new_manager
    FROM locked l
    WHERE p.ad_account_id = l.id AND l.old_manager IS DISTINCT FROM l.new_manager
    RETURNING l.id, l.old_manager, l.new_manager
  ), logged AS (
    INSERT INTO public.platform_ad_account_history (ad_account_id, from_user_id, to_user_id, changed_by)
    SELECT c.id, c.old_manager, c.new_manager, p_changed_by FROM changed c
  )
  SELECT c.id, c.old_manager FROM changed c;
END;
$$;
ALTER FUNCTION public.assign_platform_ad_accounts(TEXT[], UUID[], UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assign_platform_ad_accounts(TEXT[], UUID[], UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_platform_ad_accounts(TEXT[], UUID[], UUID) TO service_role;
