"use client";

import { useEffect, useState } from "react";
import { Bot, Pause, Undo2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { format, isToday } from "date-fns";

import { useAuth } from "@/hooks/use-auth";
import { createClient } from "@/lib/supabase/client";
import {
  automationStatus,
  type ConversationAutomationState,
} from "@/lib/conversations/automation";
import { Banner, BannerButton, fetchAiAccountStatus } from "./ai-thread-banner";

/**
 * Says who is answering this conversation, the bot or the team, and lets the
 * team switch. Shown only when the company has something that answers by
 * itself: a live flow or the AI assistant.
 */
export function AutomationBanner({
  conversationId,
  state,
  onStatusChange,
}: {
  conversationId: string;
  state: ConversationAutomationState;
  /** Tells the thread when the bot is out, so the AI banner does not claim otherwise. */
  onStatusChange?: (blocked: boolean) => void;
}) {
  const t = useTranslations("Inbox.automation");
  const { accountId } = useAuth();
  const [hasFlows, setHasFlows] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the server just answered, valid until the row itself changes.
  const rowKey = `${conversationId}|${state.automation_held}|${state.automation_paused_until}`;
  const [saved, setSaved] = useState<{
    rowKey: string;
    state: ConversationAutomationState;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void createClient()
      .from("flows")
      .select("id", { count: "exact", head: true })
      .eq("account_id", accountId)
      .eq("status", "active")
      .then(({ count }) => alive && setHasFlows((count ?? 0) > 0));
    void fetchAiAccountStatus(accountId).then((s) => alive && setAiOn(s.autoReplyOn));
    return () => {
      alive = false;
    };
  }, [accountId]);

  const current = saved?.rowKey === rowKey ? saved.state : state;
  const status = automationStatus(current, now);
  const until = current.automation_paused_until;

  // Flips back by itself when the pause ends.
  useEffect(() => {
    if (status !== "paused" || !until) return;
    const ms = Math.min(new Date(until).getTime() - Date.now() + 500, 2 ** 31 - 1);
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(ms, 0));
    return () => window.clearTimeout(timer);
  }, [status, until, now]);

  const blocked = status !== "active";
  useEffect(() => onStatusChange?.(blocked), [blocked, onStatusChange]);

  if (!hasFlows && !(aiOn && blocked)) return null;

  const change = async (action: "hold" | "resume") => {
    setBusy(true);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/automation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSaved({ rowKey, state: (await res.json()) as ConversationAutomationState });
    } catch {
      toast.error(t("error"));
    } finally {
      setBusy(false);
    }
  };

  const Icon = blocked ? UserRound : Bot;
  const date = until ? new Date(until) : null;
  const text =
    status === "paused" && date
      ? t("paused", { time: format(date, isToday(date) ? "HH:mm" : "dd/MM HH:mm") })
      : t(status === "held" ? "held" : "active");

  return (
    <Banner tone="muted">
      <div className="flex min-w-0 flex-1 items-center gap-1.5" role="status">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 font-medium text-foreground">{text}</span>
      </div>
      <BannerButton
        onClick={() => void change(blocked ? "resume" : "hold")}
        busy={busy}
        icon={blocked ? Undo2 : Pause}
      >
        {t(blocked ? "resume" : "hold")}
      </BannerButton>
    </Banner>
  );
}
