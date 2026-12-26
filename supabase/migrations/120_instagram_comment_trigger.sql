-- 120: fluxos que começam por comentário em publicação ou por resposta ao story do Instagram.
-- Pode rodar mais de uma vez.
ALTER TABLE public.flows DROP CONSTRAINT IF EXISTS flows_trigger_type_check;
ALTER TABLE public.flows ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN ('keyword', 'first_inbound_message', 'instagram_comment', 'instagram_story_reply', 'manual'));

-- Meta only sends comment notices to apps with advanced access. Reading the
-- comments of the chosen posts covers the companies until then; a comment seen
-- both ways is handled once. The site is only called when a flow needs it.
SELECT cron.schedule('instagram-comments', '* * * * *', $$
  SELECT net.http_get(
    url := 'https://crm.malybo.com.br/api/channels/comments',
    headers := jsonb_build_object('x-cron-secret', (SELECT secret FROM public.cron_secret)),
    timeout_milliseconds := 55000)
  WHERE EXISTS (
    SELECT 1 FROM public.flows f
    JOIN public.flow_versions v ON v.id = f.published_version_id
    WHERE f.status = 'active' AND v.trigger_type = 'instagram_comment');
$$);

NOTIFY pgrst, 'reload schema';
