-- Mensagens enviadas pelo aplicativo do celular (coexistência da Meta).

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS sent_from_phone BOOLEAN NOT NULL DEFAULT FALSE;

-- Same as migration 079, but the actor may be NULL: a reply typed on the
-- phone moves the card without saying who wrote it.
CREATE OR REPLACE FUNCTION public.automation_move_deal_on_crm_reply(
  p_account_id UUID,
  p_conversation_id UUID,
  p_actor_user_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_move public.automation_deal_reply_moves%ROWTYPE;
  v_moved_count INTEGER := 0;
  v_did_move BOOLEAN;
BEGIN
  IF p_actor_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = p_actor_user_id
      AND account_id = p_account_id
      AND account_role IN ('owner', 'admin', 'agent')
  ) THEN
    RAISE EXCEPTION 'CRM responder is not an agent in this account';
  END IF;

  FOR v_move IN
    SELECT * FROM public.automation_deal_reply_moves
    WHERE account_id = p_account_id
      AND conversation_id = p_conversation_id
      AND processed_at IS NULL
    ORDER BY created_at
    FOR UPDATE
  LOOP
    UPDATE public.deals
    SET stage_id = v_move.destination_stage_id,
        first_response_by = p_actor_user_id,
        first_response_at = NOW(),
        updated_at = NOW()
    WHERE id = v_move.deal_id
      AND account_id = p_account_id
      AND status = 'open'
      AND stage_id = v_move.source_stage_id;

    v_did_move := FOUND;
    IF v_did_move THEN
      v_moved_count := v_moved_count + 1;
      UPDATE public.deal_stage_history
      SET changed_by = p_actor_user_id
      WHERE id = (
        SELECT id FROM public.deal_stage_history
        WHERE deal_id = v_move.deal_id
          AND to_stage_id = v_move.destination_stage_id
          AND changed_by IS NULL
        ORDER BY changed_at DESC, id DESC
        LIMIT 1
      );
    END IF;

    UPDATE public.automation_deal_reply_moves
    SET processed_at = NOW(),
        moved_by = CASE WHEN v_did_move THEN p_actor_user_id ELSE NULL END
    WHERE deal_id = v_move.deal_id;
  END LOOP;

  RETURN v_moved_count;
END;
$$;

REVOKE ALL ON FUNCTION public.automation_move_deal_on_crm_reply(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_move_deal_on_crm_reply(UUID, UUID, UUID) TO service_role;
