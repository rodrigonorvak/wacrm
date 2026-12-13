-- Coluna "Sem interesse": envia LeadDisqualified para a Meta.
ALTER TABLE public.pipeline_stages
  DROP CONSTRAINT IF EXISTS pipeline_stages_stage_type_check;
ALTER TABLE public.pipeline_stages
  ADD CONSTRAINT pipeline_stages_stage_type_check
  CHECK (stage_type IN ('other', 'lead', 'schedule', 'purchase', 'follow_up', 'disqualified'));
