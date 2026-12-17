/**
 * Shared status badge config for broadcasts + recipients.
 *
 * Previously `statusConfig` was defined inline in both
 * /broadcasts/page.tsx and /broadcasts/[id]/page.tsx with slight
 * drift risk. One source of truth now.
 *
 * Status is plain coloured text, no box or border. Neutral statuses
 * use text-muted-foreground so the label stays legible in light mode.
 */

import type { BroadcastStatus, RecipientStatus } from "@/types";

export interface StatusDisplay {
  label: string;
  classes: string;
  /**
   * Set true for statuses that should pulse in the UI to convey
   * "live / in-flight" — currently only `sending`.
   */
  pulse?: boolean;
}

export const broadcastStatusConfig: Record<BroadcastStatus, StatusDisplay> = {
  draft: {
    label: "draft",
    classes: "text-muted-foreground",
  },
  scheduled: {
    label: "scheduled",
    classes: "text-blue-600 dark:text-blue-400",
  },
  sending: {
    label: "sending",
    classes: "text-amber-700 dark:text-amber-400",
    pulse: true,
  },
  sent: {
    label: "sent",
    classes: "text-emerald-700 dark:text-emerald-400",
  },
  failed: {
    label: "failed",
    classes: "text-red-600 dark:text-red-400",
  },
};

export const recipientStatusConfig: Record<RecipientStatus, StatusDisplay> = {
  pending: {
    label: "pending",
    classes: "text-muted-foreground",
  },
  sent: {
    label: "sent",
    classes: "text-blue-600 dark:text-blue-400",
  },
  delivered: {
    label: "delivered",
    classes: "text-emerald-700 dark:text-emerald-400",
  },
  read: {
    label: "read",
    classes: "text-emerald-700 dark:text-emerald-400",
  },
  replied: {
    label: "replied",
    classes: "text-purple-600 dark:text-purple-400",
  },
  failed: {
    label: "failed",
    classes: "text-red-600 dark:text-red-400",
  },
};

/**
 * Tolerant lookup — callers often have a generic string status
 * coming from Supabase. Falls back to the "draft" / "pending"
 * entry so the UI never crashes on an unknown value.
 */
export function getBroadcastStatus(status: string): StatusDisplay {
  return (
    broadcastStatusConfig[status as BroadcastStatus] ??
    broadcastStatusConfig.draft
  );
}

export function getRecipientStatus(status: string): StatusDisplay {
  return (
    recipientStatusConfig[status as RecipientStatus] ??
    recipientStatusConfig.pending
  );
}
