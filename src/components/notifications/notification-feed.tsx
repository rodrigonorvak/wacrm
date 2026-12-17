"use client";

import { useState } from "react";
import { AlarmClock, ArrowRight, Bell, CalendarClock, Check, Megaphone, MessageCircle, UserPlus } from "lucide-react";
import type { Notification } from "@/types";
import { toDateKey } from "@/lib/schedule-date";
import { cn } from "@/lib/utils";

type Kind = "leads" | "team" | "malybo";

const TYPES: Record<Notification["type"], { icon: typeof Bell; kind: Kind; color: string; action: string }> = {
  lead_awaiting: { icon: MessageCircle, kind: "leads", color: "#0b9b76", action: "Responder" },
  follow_up_due: { icon: CalendarClock, kind: "leads", color: "#d97706", action: "Ver lead" },
  deal_reminder: { icon: AlarmClock, kind: "leads", color: "#2f6bff", action: "Ver lead" },
  conversation_assigned: { icon: UserPlus, kind: "team", color: "#7a4dff", action: "Abrir conversa" },
  platform_message: { icon: Megaphone, kind: "malybo", color: "#e10073", action: "Abrir" },
};
const FALLBACK = { icon: Bell, kind: "malybo" as Kind, color: "#64748b", action: "Abrir" };

const FILTERS = [
  { id: "all", label: "Tudo" },
  { id: "unread", label: "Não lidas" },
  { id: "leads", label: "Leads" },
  { id: "team", label: "Equipe" },
  { id: "malybo", label: "Malybo" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

/** What each notice means, shown while there is none. */
const EXAMPLES: { type: Notification["type"]; title: string; body: string }[] = [
  { type: "lead_awaiting", title: "Lead aguardando resposta", body: "Quando alguém escreve e fica sem retorno." },
  { type: "follow_up_due", title: "Follow up de hoje", body: "Os retornos que vencem no dia." },
  { type: "deal_reminder", title: "Lembrete de lead", body: "No horário que você marcou no card." },
  { type: "conversation_assigned", title: "Conversa para você", body: "Quando a equipe passa um atendimento." },
];

/** Where the notice leads, if anywhere. */
export function hrefOf(n: Notification): string | undefined {
  if (n.conversation_id) return `/inbox?c=${n.conversation_id}`;
  if (!n.deal_id) return undefined;
  return `/pipelines/${n.deal_id}${n.pipeline_id ? `?pipeline=${encodeURIComponent(n.pipeline_id)}` : ""}`;
}

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (toDateKey(date) === toDateKey(now)) return "Hoje";
  if (toDateKey(date) === toDateKey(yesterday)) return "Ontem";
  const label = date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function TypeIcon({ type, muted }: { type: Notification["type"]; muted?: boolean }) {
  const { icon: Icon, color } = TYPES[type] ?? FALLBACK;
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center rounded-full transition-colors"
      style={muted
        ? { backgroundColor: `color-mix(in oklab, ${color} 13%, var(--card))`, color }
        : { backgroundColor: color, color: "#ffffff" }}
    >
      <Icon className="size-5" />
    </span>
  );
}

export function NotificationFeed({ notifications, markingAll, onOpen, onMarkRead, onMarkAll }: {
  notifications: Notification[];
  markingAll: boolean;
  onOpen: (n: Notification) => void;
  onMarkRead: (id: string) => void;
  onMarkAll: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const unread = notifications.filter((n) => !n.read_at).length;

  if (notifications.length === 0) {
    return (
      <div className="mx-auto max-w-3xl lg:pt-10">
        <h2 className="text-3xl font-semibold tracking-tight text-foreground max-lg:text-2xl">Tudo em dia.</h2>
        <p className="mt-2 text-[15px] text-muted-foreground">Nada esperando por você. Os próximos avisos chegam aqui:</p>
        <ul className="crm-stagger mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2">
          {EXAMPLES.map((item) => (
            <li key={item.type} className="flex items-center gap-4">
              <TypeIcon type={item.type} muted />
              <div className="min-w-0">
                <p className="font-medium text-foreground">{item.title}</p>
                <p className="text-sm text-muted-foreground">{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const shown = notifications.filter((n) =>
    filter === "all" || (filter === "unread" ? !n.read_at : (TYPES[n.type] ?? FALLBACK).kind === filter),
  );
  const groups = new Map<string, Notification[]>();
  for (const n of shown) {
    const label = dayLabel(n.created_at);
    groups.set(label, [...(groups.get(label) ?? []), n]);
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex items-center justify-between gap-3 max-lg:mb-4 max-lg:flex-wrap">
        <div role="radiogroup" aria-label="Filtrar notificações" className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={cn(
                "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors max-lg:min-h-11",
                filter === item.id ? "chip-on" : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {item.label}
              {item.id === "unread" && unread > 0 && <span className="ml-1.5 tabular-nums">{unread}</span>}
            </button>
          ))}
        </div>
        {unread > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={onMarkAll}
            className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50 max-lg:min-h-11"
          >
            <Check className="size-4" /> Marcar tudo como lido
          </button>
        )}
      </div>

      {shown.length === 0 && <p className="py-16 text-center text-[15px] text-muted-foreground">Nada por aqui.</p>}

      {[...groups].map(([label, items]) => (
        <section key={label + filter} className="mb-7">
          <h2 className="mb-2 px-2 text-sm font-semibold text-foreground">{label}</h2>
          <ul className="crm-stagger overflow-hidden rounded-3xl bg-card max-lg:bg-[var(--m-tile)]">
            {items.map((n) => {
              const { action } = TYPES[n.type] ?? FALLBACK;
              const href = hrefOf(n);
              return (
                <li key={n.id} className="group relative not-last:after:absolute not-last:after:right-5 not-last:after:bottom-0 not-last:after:left-[76px] not-last:after:h-px not-last:after:bg-border">
                  <button
                    type="button"
                    data-warm-href={href}
                    onClick={() => onOpen(n)}
                    className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none lg:px-5"
                  >
                    <TypeIcon type={n.type} muted={!!n.read_at} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[15px]", n.read_at ? "text-foreground/80" : "font-semibold text-foreground")}>{n.title}</span>
                      {n.body && <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground lg:line-clamp-1">{n.body}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2.5 text-[13px] tabular-nums text-muted-foreground">
                      <span className={cn("transition-opacity", href && "lg:group-hover:opacity-0 lg:group-focus-within:opacity-0")}>
                        {new Date(n.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      {!n.read_at && <span aria-label="Não lida" className="size-2.5 rounded-full bg-primary" />}
                    </span>
                  </button>
                  {href && (
                    <span aria-hidden className="pointer-events-none absolute top-1/2 right-5 flex -translate-y-1/2 translate-x-2 items-center gap-1.5 rounded-full chip-on px-3.5 py-1.5 text-[13px] font-medium opacity-0 transition-all duration-200 group-focus-within:translate-x-0 group-focus-within:opacity-100 group-hover:translate-x-0 group-hover:opacity-100 max-lg:hidden">
                      {action} <ArrowRight className="size-3.5" />
                    </span>
                  )}
                  {!href && !n.read_at && (
                    <button type="button" onClick={() => onMarkRead(n.id)} className="sr-only">Marcar como lida</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
