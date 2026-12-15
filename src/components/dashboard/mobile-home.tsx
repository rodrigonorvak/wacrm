"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Megaphone, MessageSquare, Send, UserPlus, type LucideIcon } from "lucide-react";
import type { ConversationsSeriesPoint, MetricsBundle, PipelineDonutData } from "@/lib/dashboard/types";
import { formatCurrency } from "@/lib/currency";
import { cn } from "@/lib/utils";

type RangeDays = 7 | 30 | 90;

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? "Bom dia," : hour < 18 ? "Boa tarde," : "Boa noite,";
}

function Skeleton({ className }: { className?: string }) {
  return <div className={cn("crm-skeleton rounded-[28px]", className)} />;
}

function DeltaChip({ value, alt }: { value: number; alt: boolean }) {
  return (
    <span
      title="Comparado com ontem"
      className={cn(
        "rounded-full px-2 py-1 text-[11px] leading-none font-semibold whitespace-nowrap tabular-nums",
        value > 0
          ? "bg-primary text-white"
          : alt
            ? "bg-black/[0.07] text-[var(--m-tile-alt-muted)]"
            : "bg-muted text-muted-foreground",
      )}
    >
      {value > 0 ? `+${value}` : value} vs ontem
    </span>
  );
}

function StatTile({
  href,
  icon: Icon,
  label,
  value,
  delta,
  alt = false,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  value: number;
  delta: number;
  alt?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-[132px] flex-col justify-between rounded-[28px] p-4 transition-transform active:scale-[0.98]",
        alt ? "bg-[var(--m-tile-alt)] text-[var(--m-tile-alt-foreground)]" : "bg-card text-foreground",
      )}
    >
      <span className="flex items-start justify-between gap-1">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", alt ? "bg-[#fff]" : "bg-muted")}>
          <Icon className="size-[18px]" strokeWidth={1.9} />
        </span>
        <DeltaChip value={delta} alt={alt} />
      </span>
      <span>
        <span className="block text-[30px] leading-none font-semibold tracking-tight tabular-nums">{value.toLocaleString("pt-BR")}</span>
        <span className={cn("mt-1.5 block text-[13px]", alt ? "text-[var(--m-tile-alt-muted)]" : "text-muted-foreground")}>{label}</span>
      </span>
    </Link>
  );
}

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");

/** One bar per day; tapping a bar shows that day's count. */
function MessagesCard({
  points,
  range,
  onRangeChange,
}: {
  points: ConversationsSeriesPoint[] | null;
  range: RangeDays;
  onRangeChange: (range: RangeDays) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const days = (points ?? []).map((point) => ({ day: point.day, total: point.incoming + point.outgoing }));
  const total = days.reduce((sum, day) => sum + day.total, 0);
  const max = Math.max(1, ...days.map((day) => day.total));
  const found = days.findIndex((day) => day.day === picked);
  const active = found >= 0 ? found : days.length - 1;
  const position = days.length > 0 ? ((active + 0.5) / days.length) * 100 : 0;
  const ticks = [0, Math.floor((days.length - 1) / 3), Math.floor(((days.length - 1) * 2) / 3), days.length - 1];

  return (
    <section className="m-hero rounded-[32px] p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="text-[38px] leading-none font-light tracking-tight tabular-nums">{total.toLocaleString("pt-BR")}</span>
          <span className="text-[13px] text-white/80">mensagens</span>
        </p>
        <div role="group" aria-label="Período" className="flex shrink-0 rounded-full bg-white/15 p-1">
          {([7, 30, 90] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-label={`Últimos ${option} dias`}
              aria-pressed={range === option}
              onClick={() => onRangeChange(option)}
              className={cn("h-8 rounded-full px-2.5 text-[12px] font-semibold", range === option ? "bg-[#fff] text-[#a0075d]" : "text-white/85")}
            >
              {option}d
            </button>
          ))}
        </div>
      </div>

      {points === null ? (
        <div className="mt-6 h-[172px] animate-pulse rounded-2xl bg-white/10" />
      ) : (
        <>
          <div className="relative mt-5 h-7">
            {days.length > 0 && (
              <span
                className="absolute -translate-x-1/2 rounded-full bg-[#121214] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-white tabular-nums"
                style={{ left: `clamp(46px, ${position}%, calc(100% - 46px))` }}
              >
                {dayLabel(days[active].day)} · {days[active].total}
              </span>
            )}
          </div>
          <div className={cn("mt-1.5 flex h-[120px] items-end", range === 90 ? "gap-px" : range === 30 ? "gap-[3px]" : "gap-2")}>
            {days.map((day, index) => (
              <button
                key={day.day}
                type="button"
                aria-label={`${dayLabel(day.day)}: ${day.total} mensagens`}
                onClick={() => setPicked(day.day)}
                className="flex h-full min-w-0 flex-1 items-end"
              >
                <span
                  className={cn("block w-full rounded-t-[3px]", index === active ? "bg-[#fff]" : "bg-gradient-to-b from-white/60 to-white/15")}
                  style={{ height: `${Math.max(3, (day.total / max) * 100)}%` }}
                />
              </button>
            ))}
          </div>
          {days.length > 0 && (
            <div className="mt-2.5 flex justify-between text-[11px] text-white/80 tabular-nums">
              {ticks.map((index) => (
                <span key={index}>{dayLabel(days[index].day)}</span>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Phone home: money in the funnel, today's numbers, messages and stages. */
export function MobileHome({
  name,
  metrics,
  pipeline,
  series,
  range,
  onRangeChange,
  currency,
}: {
  name: string;
  metrics: MetricsBundle | null;
  pipeline: PipelineDonutData | null;
  series: ConversationsSeriesPoint[] | null;
  range: RangeDays;
  onRangeChange: (range: RangeDays) => void;
  currency: string;
}) {
  const stages = pipeline?.stages ?? [];
  const maxDeals = Math.max(1, ...stages.map((stage) => stage.dealCount));
  const bars = stages.slice(0, 8);

  return (
    <div className="space-y-3 lg:hidden">
      <div className="pb-2">
        <p className="text-[15px] text-muted-foreground">{greeting()}</p>
        <h2 className="truncate text-[32px] leading-tight font-normal tracking-tight text-foreground">{name}</h2>
      </div>

      {!metrics ? (
        <Skeleton className="h-[176px]" />
      ) : (
        <Link href="/pipelines" className="relative block overflow-hidden rounded-[32px] bg-primary p-5 text-white transition-transform active:scale-[0.99]">
          <span className="flex items-start justify-between gap-3">
            <span className="pt-2 text-[15px] font-medium">Em aberto no funil</span>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#fff] text-[#121214]">
              <ArrowUpRight className="size-5" strokeWidth={1.9} />
            </span>
          </span>
          <span className="mt-1 block truncate text-[38px] leading-tight font-semibold tracking-tight tabular-nums">
            {formatCurrency(metrics.openDealsValue, currency)}
          </span>
          <span className="mt-3 flex items-end justify-between gap-4">
            <span className="rounded-full bg-[#fff] px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap text-[#121214] tabular-nums">
              {metrics.openDealsCount.toLocaleString("pt-BR")} {metrics.openDealsCount === 1 ? "lead" : "leads"}
            </span>
            <span aria-hidden="true" className="flex h-14 items-end gap-1.5">
              {bars.map((stage, index) => (
                <span
                  key={stage.id}
                  className={cn("w-2.5 rounded-full", index === bars.length - 1 ? "bg-[#fff]" : "bg-[#5c0030]")}
                  style={{ height: `${Math.max(18, (stage.dealCount / maxDeals) * 100)}%` }}
                />
              ))}
            </span>
          </span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3">
        {!metrics ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px]" />)
        ) : (
          <>
            <StatTile
              href="/contacts"
              icon={UserPlus}
              label="Contatos novos hoje"
              value={metrics.newContactsToday.current}
              delta={metrics.newContactsToday.current - metrics.newContactsToday.previous}
            />
            <StatTile
              alt
              href="/inbox"
              icon={MessageSquare}
              label="Conversas abertas"
              value={metrics.activeConversations.current}
              delta={metrics.activeConversations.previous}
            />
            <StatTile
              alt
              href="/pipelines"
              icon={Megaphone}
              label="Leads de anúncio hoje"
              value={metrics.adLeadsToday.current}
              delta={metrics.adLeadsToday.current - metrics.adLeadsToday.previous}
            />
            <StatTile
              href="/inbox"
              icon={Send}
              label="Mensagens enviadas"
              value={metrics.messagesSentToday.current}
              delta={metrics.messagesSentToday.current - metrics.messagesSentToday.previous}
            />
          </>
        )}
      </div>

      <MessagesCard points={series} range={range} onRangeChange={onRangeChange} />

      {stages.length > 0 && (
        <section className="rounded-[28px] bg-card p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-[17px] font-semibold text-foreground">Leads por etapa</h3>
            <Link href="/pipelines" className="text-[13px] font-semibold text-primary">
              Ver funil
            </Link>
          </div>
          <ul className="mt-4 space-y-3.5">
            {stages.map((stage) => (
              <li key={stage.id}>
                <p className="flex items-baseline justify-between gap-3 text-[14px]">
                  <span className="min-w-0 truncate text-foreground">{stage.name}</span>
                  <span className="shrink-0 font-semibold text-foreground tabular-nums">{stage.dealCount}</span>
                </p>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(stage.dealCount / maxDeals) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
