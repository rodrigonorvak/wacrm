-- Convite de cliente cadastrado à mão na Central, sem passar pelo contrato.
-- Mesmo link de uso único da equipe; a empresa dele é criada como em um cadastro normal.
ALTER TABLE public.team_invites DROP CONSTRAINT IF EXISTS team_invites_system_check;
ALTER TABLE public.team_invites ADD CONSTRAINT team_invites_system_check
  CHECK (system IN ('crm', 'panel', 'client'));
