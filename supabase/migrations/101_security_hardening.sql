-- Security hardening found by the 2026-12-15 audit.

-- 1. A signed-in user could approve (or un-suspend) themselves by
--    writing profiles.access_status. Only the server may change it.
CREATE OR REPLACE FUNCTION public.enforce_profile_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF (NEW.account_role IS DISTINCT FROM OLD.account_role
      OR NEW.account_id IS DISTINCT FROM OLD.account_id
      OR NEW.access_status IS DISTINCT FROM OLD.access_status
      OR NEW.user_id IS DISTINCT FROM OLD.user_id)
     AND current_user IN ('authenticated', 'anon')
  THEN
    RAISE EXCEPTION
      'account_role, account_id, access_status and user_id cannot be changed directly'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

-- Profiles are created by the signup trigger or by the server. A direct
-- insert could pick any account, role and status.
DROP POLICY IF EXISTS profiles_insert ON public.profiles;

-- 2. Internal functions: server only. Supabase grants EXECUTE to anon and
--    authenticated by default, so revoking from PUBLIC is not enough.
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'approve_account_creation_request',
        '_bcast_bump',
        'recompute_broadcast_counts',
        'claim_ai_reply_slot',
        'merge_duplicate_contacts',
        'merge_duplicate_conversations',
        'dispatch_follow_up_due_notifications'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
  END LOOP;

  -- These check the caller themselves; a visitor never needs them.
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'redeem_invitation',
        'remove_account_member',
        'set_member_role',
        'touch_presence',
        'transfer_account_ownership'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn);
  END LOOP;
END;
$$;

-- 3. Server-only tables (RLS on, no policies): second lock.
REVOKE ALL ON
  public.automation_pending_executions,
  public.lead_integration_deduplication,
  public.form_stage_moves,
  public.platform_meta_apps,
  public.push_deal_notices
FROM anon, authenticated;

-- 4. Public buckets still open a file by its exact link, but nobody can
--    list the folders anymore. Members keep access to their own files.
DROP POLICY IF EXISTS "Flow media is publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Chat media is publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Account logos are publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Form media is publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Members can read own public media" ON storage.objects;
CREATE POLICY "Members can read own public media" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('flow-media', 'chat-media', 'account-logos', 'form-media')
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.access_status = 'approved'
        AND (storage.foldername(objects.name))[1] IN (p.account_id::text, 'account-' || p.account_id::text)
    )
  );

-- 5. Rate limit shared by every server instance.
CREATE TABLE IF NOT EXISTS public.security_rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS security_rate_limits_reset_idx ON public.security_rate_limits (reset_at);
ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_rate_limits FROM anon, authenticated;
GRANT ALL ON public.security_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.hit_rate_limit(p_key TEXT, p_window_seconds INTEGER)
RETURNS INTEGER
LANGUAGE sql
SET search_path TO 'public'
AS $$
  INSERT INTO public.security_rate_limits AS r (key, hits, reset_at)
  VALUES (p_key, 1, now() + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.hits + 1 END,
    reset_at = CASE WHEN r.reset_at <= now() THEN EXCLUDED.reset_at ELSE r.reset_at END
  RETURNING hits;
$$;
REVOKE ALL ON FUNCTION public.hit_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_rate_limit(TEXT, INTEGER) TO service_role;

SELECT cron.schedule(
  'rate-limit-cleanup',
  '17 * * * *',
  $$DELETE FROM public.security_rate_limits WHERE reset_at < now() - interval '1 hour'$$
);

NOTIFY pgrst, 'reload schema';
