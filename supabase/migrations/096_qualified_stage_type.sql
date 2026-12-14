-- Coluna "Lead MQL": envia LeadQualified para a Meta.
ALTER TABLE public.pipeline_stages
  DROP CONSTRAINT IF EXISTS pipeline_stages_stage_type_check;
ALTER TABLE public.pipeline_stages
  ADD CONSTRAINT pipeline_stages_stage_type_check
  CHECK (stage_type IN ('other', 'lead', 'qualified', 'schedule', 'purchase', 'follow_up', 'disqualified'));
