import type { SupabaseClient } from '@supabase/supabase-js'

/** Columns that say whether a person is in charge (migration 115). */
export interface ConversationAutomationState {
  automation_held?: boolean | null
  automation_paused_until?: string | null
}

export type AutomationStatus = 'active' | 'paused' | 'held'

/** Who answers this conversation now: the bot, or a person (for a while or until released). */
export function automationStatus(
  conversation: ConversationAutomationState | null | undefined,
  now: number = Date.now(),
): AutomationStatus {
  if (conversation?.automation_held) return 'held'
  const until = conversation?.automation_paused_until
  return until && new Date(until).getTime() > now ? 'paused' : 'active'
}

/**
 * Someone on the team answered. Pauses the bot in this conversation for the
 * time the company chose and ends the flow step that was waiting for the
 * customer. Timed waits are kept and continue when the pause is over.
 *
 * Best-effort: the message was already sent, so this never throws.
 */
export async function pauseAutomationForAgent(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
): Promise<void> {
  try {
    const { error } = await db.rpc('pause_conversation_automation', {
      p_account_id: accountId,
      p_conversation_id: conversationId,
    })
    if (error) console.error('[automation] pause failed:', error.message)
  } catch (error) {
    console.error('[automation] pause threw:', error)
  }
}
