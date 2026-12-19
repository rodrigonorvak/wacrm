-- Support access exists to connect integrations. The funnels (names and stages,
-- never deals) are only read, to build an automation; they are no longer
-- created, changed or deleted from there.

DROP POLICY IF EXISTS pipelines_platform_admin_support ON public.pipelines;
CREATE POLICY pipelines_platform_admin_support ON public.pipelines
  FOR SELECT
  USING (public.is_platform_admin_account_session(account_id));

DROP POLICY IF EXISTS pipeline_stages_platform_admin_support ON public.pipeline_stages;
CREATE POLICY pipeline_stages_platform_admin_support ON public.pipeline_stages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.pipelines p
      WHERE p.id = pipeline_stages.pipeline_id
        AND public.is_platform_admin_account_session(p.account_id)
    )
  );
