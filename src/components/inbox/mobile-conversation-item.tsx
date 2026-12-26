"use client";

import type { Conversation } from "@/types";
import { ChannelIcon } from "@/components/flows/channel-icons";
import { InitialAvatar } from "@/components/ui/initial-avatar";
import { cn } from "@/lib/utils";

/** "10:24" today, "Ontem", the weekday in the last week, then the date. */
function shortTime(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const age = today.getTime() - date.getTime();
  if (age <= 0) return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (age <= 86_400_000) return "Ontem";
  if (age <= 6 * 86_400_000) return date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

const CHIPS = {
  scheduled: { label: "Programada", className: "bg-violet-500/15 text-[color-mix(in_srgb,#7c3aed_65%,var(--foreground))]" },
  pending: { label: "Pendente", className: "bg-amber-500/18 text-[color-mix(in_srgb,#b45309_65%,var(--foreground))]" },
  ad: { label: "Anúncio", className: "bg-sky-500/15 text-[color-mix(in_srgb,#0369a1_65%,var(--foreground))]" },
  closed: { label: "Fechada", className: "bg-[var(--m-tile)] text-muted-foreground" },
} as const;

/** One row of the phone inbox: who, what they said, when and what is pending. */
export function MobileConversationItem({
  conversation,
  name,
  emptyText,
  hasScheduledMessage,
  showChannel,
  onSelect,
}: {
  conversation: Conversation;
  name: string;
  emptyText: string;
  hasScheduledMessage: boolean;
  /** Only when the company talks in more than one channel. */
  showChannel: boolean;
  onSelect: () => void;
}) {
  const unread = conversation.unread_count > 0;
  const chip = hasScheduledMessage
    ? CHIPS.scheduled
    : conversation.status === "pending"
      ? CHIPS.pending
      : conversation.status === "closed"
        ? CHIPS.closed
        : conversation.contact?.has_ad_referral
          ? CHIPS.ad
          : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      className="relative flex min-h-[80px] w-full items-center gap-3 px-4 py-3 text-left transition-opacity after:absolute after:right-0 after:bottom-0 after:left-[80px] after:h-px after:bg-border active:opacity-60 [-webkit-tap-highlight-color:transparent]"
    >
      <InitialAvatar name={name} src={conversation.contact?.avatar_url} className="size-[52px]">
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-0 bottom-0 size-3.5 rounded-full ring-[3px] ring-[var(--m-sheet)]",
            conversation.status === "open" ? "bg-emerald-500" : conversation.status === "pending" ? "bg-amber-500" : "bg-[#a3a3ab]",
          )}
        />
      </InitialAvatar>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[16px] text-foreground", unread ? "font-semibold" : "font-medium")}>{name}</span>
          {chip && <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11.5px] leading-none font-medium", chip.className)}>{chip.label}</span>}
          <time dateTime={conversation.last_message_at} className={cn("shrink-0 text-[12px] tabular-nums", unread ? "font-semibold text-primary" : "text-muted-foreground")}>
            {shortTime(conversation.last_message_at)}
          </time>
        </span>
        <span className="mt-1 flex items-center gap-1.5">
          {showChannel && <ChannelIcon channel={conversation.channel ?? "whatsapp"} className="size-4 shrink-0 text-muted-foreground" />}
          <span className={cn("min-w-0 flex-1 truncate text-[14px]", unread ? "text-foreground" : "text-muted-foreground")}>
            {conversation.last_message_text || emptyText}
          </span>
          {unread && (
            <span aria-label={`${conversation.unread_count} não lidas`} className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[12px] font-semibold text-white tabular-nums">
              {conversation.unread_count > 99 ? "99+" : conversation.unread_count}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
