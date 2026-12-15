"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarCheck, ChevronLeft, ChevronRight, MessageCircle, Search, SlidersHorizontal, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { toDateKey } from "@/lib/schedule-date";
import { loadCalendar, type CalendarEvent, type PipelineOption } from "@/lib/calendar/load-calendar";
import { filterCalendarEvents } from "@/lib/calendar/filter-events";
import { addDays, calendarRange, daysInRange, startOfDay } from "@/lib/calendar/calendar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const LOCALE = "pt-BR";
/** The agenda keeps going a little after the month shown. */
const EXTRA_DAYS = 14;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Hoje, 15 de dezembro" / "Quinta, 17 de dezembro" */
function dayTitle(day: Date): string {
  const today = startOfDay(new Date());
  const key = toDateKey(day);
  const name =
    key === toDateKey(today)
      ? "Hoje"
      : key === toDateKey(addDays(today, 1))
        ? "Amanhã"
        : capitalize(day.toLocaleDateString(LOCALE, { weekday: "long" }).replace("-feira", ""));
  return `${name}, ${day.toLocaleDateString(LOCALE, { day: "numeric", month: "long" })}`;
}

/** The day stays in the address, so coming back from a lead returns to it. */
function dayFromAddress(): Date | null {
  const key = new URLSearchParams(window.location.search).get("dia") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const day = new Date(`${key}T00:00:00`);
  return Number.isNaN(day.getTime()) ? null : day;
}

function EventRow({ event, noName, status }: { event: CalendarEvent; noName: string; status?: string }) {
  const deal = event.kind === "deal";
  const Icon = deal ? CalendarCheck : MessageCircle;
  const className = "flex min-h-[76px] items-center gap-3 rounded-[24px] bg-card py-3 pr-3.5 pl-4";
  const body = (
    <>
      <span className="w-[46px] shrink-0 text-[15px] font-semibold text-foreground tabular-nums">
        {event.start.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}
      </span>
      <span aria-hidden="true" className={cn("h-10 w-1 shrink-0 rounded-full", deal ? "bg-primary" : "bg-violet-500")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold text-foreground">{event.name || noName}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Icon className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          <span className="truncate">{[event.subtitle, status].filter(Boolean).join(" · ")}</span>
        </span>
        {event.labels.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {event.labels.map((label) => (
              <span
                key={label.id}
                className="inline-flex h-[22px] max-w-full items-center rounded-full px-2 text-[11.5px] font-medium"
                style={{
                  backgroundColor: `color-mix(in srgb, ${label.color} 16%, transparent)`,
                  color: `color-mix(in srgb, ${label.color} 62%, var(--foreground))`,
                }}
              >
                <span className="truncate">{label.name}</span>
              </span>
            ))}
          </span>
        )}
      </span>
      {deal && <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />}
    </>
  );
  return deal ? (
    <Link href={`/pipelines/${event.id}?return=calendar`} className={cn(className, "transition-transform active:scale-[0.985] [-webkit-tap-highlight-color:transparent]")}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Phone calendar: the month on top and the agenda below, from the chosen day on. */
export function MobileCalendar({ initialDate }: { initialDate: Date }) {
  const t = useTranslations("Calendar");
  const { accountId } = useAuth();
  const [selected, setSelected] = useState(() => dayFromAddress() ?? startOfDay(initialDate));
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [pipeline, setPipeline] = useState("all");
  const [search, setSearch] = useState("");
  const [showDeals, setShowDeals] = useState(true);
  const [showMessages, setShowMessages] = useState(false);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [loaded, setLoaded] = useState<{ key: string; events: CalendarEvent[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const range = useMemo(() => calendarRange(month, "month"), [month]);
  const monthKey = `${accountId}:${toDateKey(month)}`;

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    loadCalendar(accountId, range.start, addDays(range.end, EXTRA_DAYS))
      .then((result) => {
        if (cancelled) return;
        setPipelines(result.pipelines);
        setLoaded({ key: monthKey, events: result.events });
        setFailed(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("Failed to load calendar:", error);
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, range, monthKey, refresh]);

  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  useEffect(() => {
    window.addEventListener("scheduled-messages-changed", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("scheduled-messages-changed", reload);
      window.removeEventListener("focus", reload);
    };
  }, [reload]);

  const choose = (day: Date) => {
    setSelected(day);
    setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    window.history.replaceState(null, "", `/calendar?dia=${toDateKey(day)}`);
  };
  const changeMonth = (step: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + step, 1);
    const today = startOfDay(new Date());
    const hasToday = today.getFullYear() === next.getFullYear() && today.getMonth() === next.getMonth();
    choose(hasToday ? today : next);
  };

  const ready = loaded?.key === monthKey;
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    if (!ready || !loaded) return map;
    const visible = filterCalendarEvents(loaded.events, { showDeals, showMessages, pipeline, search, locale: LOCALE });
    for (const event of [...visible].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const key = toDateKey(event.start);
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return map;
  }, [ready, loaded, showDeals, showMessages, pipeline, search]);

  const days = daysInRange(range.start, range.end);
  const todayKey = toDateKey(new Date());
  const selectedKey = toDateKey(selected);
  const selectedEvents = byDay.get(selectedKey) ?? [];
  const nextDays = [...byDay.keys()].filter((key) => key > selectedKey).sort();
  const filtering = pipeline !== "all" || !showDeals || showMessages;
  const roundButton = "flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-transform active:scale-90";

  const row = (event: CalendarEvent) => (
    <li key={`${event.kind}-${event.id}`}>
      <EventRow
        event={event}
        noName={t("noName")}
        status={event.messageStatus === "processing" ? t("processing") : event.messageStatus === "uncertain" ? t("uncertain") : undefined}
      />
    </li>
  );

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <section aria-label={t("title")} className="rounded-[28px] bg-card p-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate pl-1 text-[18px] font-semibold tracking-tight text-foreground" aria-live="polite">
            {capitalize(month.toLocaleDateString(LOCALE, { month: "long" }))}
            {month.getFullYear() !== new Date().getFullYear() && <span className="font-normal text-muted-foreground"> {month.getFullYear()}</span>}
          </h2>
          {selectedKey !== todayKey && (
            <button type="button" onClick={() => choose(startOfDay(new Date()))} className="h-11 shrink-0 rounded-full bg-muted px-3.5 text-[14px] font-medium text-foreground active:scale-95">
              {t("today")}
            </button>
          )}
          <button type="button" aria-label={t("previousMonth")} onClick={() => changeMonth(-1)} className={roundButton}>
            <ChevronLeft className="size-5" strokeWidth={1.9} />
          </button>
          <button type="button" aria-label={t("nextMonth")} onClick={() => changeMonth(1)} className={roundButton}>
            <ChevronRight className="size-5" strokeWidth={1.9} />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-7 text-center">
          {days.slice(0, 7).map((day) => (
            <span key={toDateKey(day)} aria-hidden="true" className="pb-1.5 text-[12px] text-muted-foreground">
              {day.toLocaleDateString(LOCALE, { weekday: "narrow" })}
            </span>
          ))}
          {days.map((day) => {
            const key = toDateKey(day);
            const events = byDay.get(key) ?? [];
            const active = key === selectedKey;
            const outside = day.getMonth() !== month.getMonth();
            const kinds = [events.some((event) => event.kind === "deal") && "bg-primary", events.some((event) => event.kind === "message") && "bg-violet-500"].filter(Boolean);
            return (
              <button
                key={key}
                type="button"
                onClick={() => choose(day)}
                aria-pressed={active}
                aria-label={`${day.toLocaleDateString(LOCALE, { dateStyle: "full" })}${events.length ? `, ${events.length} ${events.length === 1 ? "compromisso" : "compromissos"}` : ""}`}
                className="flex h-12 items-center justify-center [-webkit-tap-highlight-color:transparent]"
              >
                <span
                  className={cn(
                    "relative flex size-11 items-center justify-center rounded-full text-[16px] tabular-nums transition-colors duration-200",
                    active ? "bg-primary font-semibold text-white" : outside ? "text-muted-foreground/50" : "text-foreground",
                    !active && key === todayKey && "bg-muted font-semibold text-[var(--m-pink-text)]",
                  )}
                >
                  {day.getDate()}
                  {kinds.length > 0 && (
                    <span aria-hidden="true" className="absolute bottom-1.5 flex gap-0.5">
                      {kinds.map((color) => (
                        <span key={String(color)} className={cn("size-[5px] rounded-full", active ? "bg-[#fff]" : color)} />
                      ))}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("search")}
            aria-label={t("search")}
            className="h-12 w-full rounded-full bg-card pr-12 pl-11 text-[16px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/50"
          />
          {search && (
            <button type="button" aria-label="Limpar busca" onClick={() => setSearch("")} className="absolute top-0 right-0 flex size-12 items-center justify-center text-muted-foreground">
              <X className="size-[18px]" />
            </button>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t("filters")} className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-card text-foreground active:scale-95">
            <SlidersHorizontal className="size-[19px]" strokeWidth={1.9} />
            {filtering && <span className="absolute top-2.5 right-2.5 size-2.5 rounded-full bg-primary ring-2 ring-card" />}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[60dvh] w-64 rounded-2xl p-1.5">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Mostrar</DropdownMenuLabel>
              <DropdownMenuCheckboxItem checked={showDeals} onCheckedChange={setShowDeals} className="min-h-11 rounded-xl">
                {t("appointments")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem checked={showMessages} onCheckedChange={setShowMessages} className="min-h-11 rounded-xl">
                {t("scheduledMessages")}
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            {pipelines.length > 1 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t("pipeline")}</DropdownMenuLabel>
                  {[{ id: "all", name: t("allPipelines") }, ...pipelines].map((item) => (
                    <DropdownMenuCheckboxItem key={item.id} checked={pipeline === item.id} onCheckedChange={() => setPipeline(item.id)} className="min-h-11 rounded-xl">
                      <span className="truncate">{item.name}</span>
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {failed && !ready ? (
        <div role="alert" className="rounded-[26px] bg-card p-5 text-center">
          <p className="text-[14px] text-muted-foreground">{t("loadError")}</p>
          <button type="button" onClick={reload} className="mt-3 h-11 rounded-full bg-primary px-5 text-[14px] font-medium text-white">
            {t("retry")}
          </button>
        </div>
      ) : !ready ? (
        <div aria-busy="true" aria-label={t("loading")} className="space-y-2.5 pt-2">
          {[0, 1, 2].map((item) => (
            <div key={item} className="crm-skeleton h-[76px] rounded-[24px]" />
          ))}
        </div>
      ) : (
        <div className="space-y-5 pt-2">
          <section key={selectedKey}>
            <h3 className="flex items-baseline justify-between px-1.5 pb-2 text-[16px] font-semibold text-foreground">
              {dayTitle(selected)}
              {selectedEvents.length > 0 && <span className="text-[13px] font-normal text-muted-foreground tabular-nums">{selectedEvents.length}</span>}
            </h3>
            {selectedEvents.length > 0 ? (
              <ul className="crm-stagger space-y-2.5">{selectedEvents.map(row)}</ul>
            ) : (
              <p className="rounded-[24px] bg-card px-5 py-6 text-center text-[14px] text-muted-foreground">
                {search ? "Nada encontrado neste dia." : "Nenhum compromisso neste dia."}
              </p>
            )}
          </section>
          {nextDays.map((key) => (
            <section key={key}>
              <h3 className="px-1.5 pb-2 text-[13px] font-medium text-muted-foreground">{dayTitle(new Date(`${key}T00:00:00`))}</h3>
              <ul className="crm-stagger space-y-2.5">{byDay.get(key)!.map(row)}</ul>
            </section>
          ))}
          <p className="px-4 text-center text-[12px] text-muted-foreground">{t("noTime")}</p>
        </div>
      )}
    </div>
  );
}
