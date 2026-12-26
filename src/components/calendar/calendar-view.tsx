"use client";

import { PageBar } from "@/components/layout/page-bar";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, MessageCircle, Plus, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ScheduleLeadDialog } from "@/components/calendar/schedule-lead-dialog";
import { useAuth } from "@/hooks/use-auth";
import { toDateKey } from "@/lib/schedule-date";
import { loadCalendar, type CalendarEvent, type PipelineOption } from "@/lib/calendar/load-calendar";
import { filterCalendarEvents } from "@/lib/calendar/filter-events";
import {
  addDays,
  calendarRange,
  daysInRange,
  positionEvents,
  shiftCalendar,
  startOfWeek,
  type CalendarView,
} from "@/lib/calendar/calendar";
import { cn } from "@/lib/utils";

/** Pixels per hour; positionEvents uses the same scale. */
const HOUR = 64;
const PIPELINE_COLORS = ["#e10073", "#2f6bff", "#0b9b76", "#d97706", "#7a4dff", "#0891b2", "#c2410c"];
const MESSAGE_COLOR = "#64748b";

// "dezembro de 2026" -> "Dezembro de 2026" (CSS capitalize would also give "De").
function monthLabel(date: Date, locale: string) {
  const label = date.toLocaleDateString(locale, { month: "long", year: "numeric" });
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

function weekday(date: Date, locale: string) {
  return date.toLocaleDateString(locale, { weekday: "short" }).replace(".", "");
}

function clock(date: Date, locale: string) {
  return date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/** Half hour under the pointer, inside a day column. */
function slotAt(day: Date, offsetY: number): Date {
  const half = Math.max(0, Math.min(47, Math.floor(offsetY / (HOUR / 2))));
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(half / 2), (half % 2) * 30);
}

function nextHour(day: Date): Date {
  const now = new Date();
  const hour = toDateKey(day) === toDateKey(now) ? Math.min(now.getHours() + 1, 23) : 9;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour);
}

function MiniCalendar({ date, busy, onSelect, locale, t }: {
  date: Date;
  busy: Map<string, string[]>;
  onSelect: (date: Date) => void;
  locale: string;
  t: ReturnType<typeof useTranslations>;
}) {
  const [month, setMonth] = useState(() => new Date(date.getFullYear(), date.getMonth(), 1));
  useEffect(() => {
    // Keep the mini calendar in sync when the main calendar navigates.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  }, [date]);
  const firstDay = startOfWeek(month);
  const days = daysInRange(firstDay, addDays(firstDay, 42));
  const todayKey = toDateKey(new Date());
  const selectedKey = toDateKey(date);
  const shift = (delta: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1));
  const arrow = "rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-card hover:text-foreground";
  return (
    <div>
      <div className="mb-2 flex items-center justify-between pl-2">
        <span className="text-sm font-semibold">{monthLabel(month, locale)}</span>
        <div className="flex">
          <button type="button" aria-label={t("previousMonth")} className={arrow} onClick={() => shift(-1)}><ChevronLeft className="size-4" /></button>
          <button type="button" aria-label={t("nextMonth")} className={arrow} onClick={() => shift(1)}><ChevronRight className="size-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-xs tabular-nums">
        {days.slice(0, 7).map((day) => (
          <span key={toDateKey(day)} className="py-1 text-muted-foreground">
            {day.toLocaleDateString(locale, { weekday: "narrow" })}
          </span>
        ))}
        {days.map((day) => {
          const key = toDateKey(day);
          const isSelected = key === selectedKey;
          return (
            <button key={key} type="button" onClick={() => onSelect(day)}
              aria-label={day.toLocaleDateString(locale, { dateStyle: "full" })}
              aria-pressed={isSelected}
              className={cn("relative mx-auto flex size-8 items-center justify-center rounded-full transition-colors hover:bg-card",
                day.getMonth() !== month.getMonth() && "opacity-35",
                key === todayKey && "font-bold text-primary",
                isSelected && "bg-primary text-white hover:bg-primary-hover")}>
              {day.getDate()}
              <span className="absolute bottom-0.5 flex gap-0.5" aria-hidden>
                {busy.get(key)?.slice(0, 3).map((color) => (
                  <i key={color} className="size-1 rounded-full" style={{ backgroundColor: isSelected ? "#ffffff" : color }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FilterRow({ color, label, checked, onChange }: { color: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-card">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-2 text-white transition-all peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20"
        style={{ borderColor: color, backgroundColor: checked ? color : "transparent" }}
      >
        {checked && <Check className="size-3" strokeWidth={3.5} />}
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </label>
  );
}

export function CalendarScreen({ initialDate }: { initialDate: Date }) {
  const t = useTranslations("Calendar");
  const locale = useLocale();
  const { accountId } = useAuth();
  const [date, setDate] = useState(initialDate);
  const [view, setView] = useState<CalendarView>("four");
  const [direction, setDirection] = useState(1);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [showDeals, setShowDeals] = useState(true);
  const [showMessages, setShowMessages] = useState(false);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(initialDate);
  const [hover, setHover] = useState<Date | null>(null);
  const [slot, setSlot] = useState<Date | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const range = useMemo(() => calendarRange(date, view), [date, view]);
  // The whole month is loaded at once: moving inside it is instant and the
  // small calendar can mark the busy days.
  const month = useMemo(() => calendarRange(date, "month"), [date]);
  const startKey = toDateKey(month.start);
  const endKey = toDateKey(range.end > month.end ? range.end : month.end);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const start = new Date(`${startKey}T00:00:00`);
    const end = new Date(`${endKey}T00:00:00`);
    void loadCalendar(accountId, start, end).then((result) => {
      if (cancelled) return;
      setPipelines(result.pipelines);
      setEvents(result.events);
      setError(false);
    }).catch((err: unknown) => {
      if (cancelled) return;
      console.error("Failed to load calendar:", err);
      setEvents([]);
      setError(true);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [accountId, startKey, endKey, refresh]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // Opens on the working day, or a little before the current time.
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(7, Math.min(new Date().getHours() - 2, 15)) * HOUR - 12;
  }, [view]);

  const reload = useCallback(() => setRefresh((value) => value + 1), []);
  useEffect(() => {
    window.addEventListener("scheduled-messages-changed", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("scheduled-messages-changed", reload);
      window.removeEventListener("focus", reload);
    };
  }, [reload]);

  const goTo = (next: Date, nextView?: CalendarView) => {
    setDirection(next >= date ? 1 : -1);
    setDate(next);
    if (nextView) setView(nextView);
  };

  const colors = useMemo(
    () => new Map(pipelines.map((item, index) => [item.id, PIPELINE_COLORS[index % PIPELINE_COLORS.length]])),
    [pipelines],
  );
  const colorOf = useCallback(
    (event: CalendarEvent) => (event.kind === "message" ? MESSAGE_COLOR : colors.get(event.pipelineId ?? "") ?? PIPELINE_COLORS[0]),
    [colors],
  );
  const days = useMemo(() => daysInRange(range.start, range.end), [range]);
  const visibleEvents = useMemo(
    () =>
      filterCalendarEvents(events, { showDeals, showMessages, pipeline: "all", search, locale })
        .filter((event) => !event.pipelineId || !hidden.has(event.pipelineId))
        .sort((a, b) => a.start.getTime() - b.start.getTime()),
    [events, hidden, locale, search, showDeals, showMessages],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of visibleEvents) {
      const key = toDateKey(event.start);
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return map;
  }, [visibleEvents]);
  const busy = useMemo(
    () => new Map([...byDay].map(([key, list]) => [key, [...new Set(list.map(colorOf))]])),
    [byDay, colorOf],
  );
  const upcoming = visibleEvents.filter((event) => event.start >= now).slice(0, 4);
  const todayKey = toDateKey(now);
  const slide = direction > 0 ? "cal-next" : "cal-prev";
  const slideKey = toDateKey(range.start) + view;

  const eventNode = (event: CalendarEvent, compact: boolean, style?: React.CSSProperties) => {
    const status = event.messageStatus === "processing"
      ? t("processing") : event.messageStatus === "uncertain" ? t("uncertain") : "";
    const name = event.name || t("noName");
    const props = {
      title: [clock(event.start, locale), name, event.subtitle, status, event.labels.map((label) => label.name).join(", ")].filter(Boolean).join(" · "),
      style: { ...style, "--event": colorOf(event) } as React.CSSProperties,
      className: cn(
        "cal-event block overflow-hidden rounded-lg px-2 text-left text-xs leading-4",
        compact ? "w-full truncate py-0.5" : "absolute h-12 py-1.5",
        event.start < now && "cal-event-past",
      ),
      onMouseEnter: () => setHover(null),
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
    };
    const content = (
      <>
        <span className="block truncate font-semibold">
          {compact && <span className="mr-1 font-normal tabular-nums">{clock(event.start, locale)}</span>}
          {event.kind === "message" && <MessageCircle className="mr-1 inline size-3 -translate-y-px" aria-hidden />}
          {name}
        </span>
        {!compact && (
          <span className="flex items-center gap-1 opacity-80">
            <span className="tabular-nums">{clock(event.start, locale)}</span>
            <span className="min-w-0 truncate">{status || event.subtitle}</span>
            {event.labels.map((label) => <i key={label.id} className="size-2 shrink-0 rounded-full" style={{ backgroundColor: label.color }} />)}
          </span>
        )}
      </>
    );
    return event.kind === "deal"
      ? <Link key={event.id} href={`/pipelines/${event.id}?return=calendar`} {...props}>{content}</Link>
      : <div key={event.id} {...props}>{content}</div>;
  };

  const step = (delta: number) => goTo(shiftCalendar(date, view, delta));
  const nowTop = (now.getHours() + now.getMinutes() / 60) * HOUR;

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] min-h-[560px] gap-6 text-foreground">
      <PageBar
        desktopOnly
        start={
          <>
          <h2 key={`${date.getFullYear()}-${date.getMonth()}`} className="cal-month order-last ml-1 max-xl:hidden text-sm font-medium whitespace-nowrap">{monthLabel(date, locale)}</h2>
          <button type="button" aria-label={t("previous")} onClick={() => step(-1)} className="rounded-full p-1.5 transition-colors hover:bg-muted"><ChevronLeft className="size-[18px]" /></button>
          <button type="button" aria-label={t("next")} onClick={() => step(1)} className="rounded-full p-1.5 transition-colors hover:bg-muted"><ChevronRight className="size-[18px]" /></button>
          <button type="button" onClick={() => goTo(new Date())} className="rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-muted">{t("today")}</button>
          </>
        }
      >
          <label className="relative block">
            <span className="sr-only">{t("search")}</span>
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input id="calendar-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("search")} className="h-9 w-32 xl:w-52 rounded-full bg-muted pl-9 pr-3 text-sm outline-none focus-visible:ring-4 focus-visible:ring-primary/15" />
          </label>
          <div role="radiogroup" aria-label={t("view")} className="inline-flex items-center rounded-full bg-muted p-1">
            {(["day", "four", "week", "month"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[13px] xl:px-3.5 font-medium transition-colors",
                  view === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(value)}
              </button>
            ))}
          </div>
      </PageBar>
      <aside className="flex w-60 shrink-0 flex-col gap-6 overflow-y-auto pb-2 [scrollbar-width:none]">
        <Button className="h-11 w-full shrink-0 rounded-full text-[15px]" onClick={() => setSlot(nextHour(date))}>
          <Plus className="size-4" /> Agendar lead
        </Button>
        <MiniCalendar date={date} busy={busy} onSelect={(day) => goTo(day)} locale={locale} t={t} />
        <div>
          <h3 className="mb-1.5 px-2 text-sm font-semibold">Próximos</h3>
          {upcoming.length === 0 ? (
            <p className="px-2 text-[13px] leading-5 text-muted-foreground">
              {loading ? t("loading") : "Agenda livre. Clique em um horário para marcar um lead."}
            </p>
          ) : (
            <ul className="crm-stagger">
              {upcoming.map((event) => (
                <li key={event.id}>
                  <button type="button" onClick={() => goTo(event.start)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-card">
                    <i className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf(event) }} />
                    <span className="min-w-0 flex-1 truncate text-sm">{event.name || t("noName")}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {toDateKey(event.start) === todayKey ? clock(event.start, locale) : event.start.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-1.5 px-2 text-sm font-semibold">O que mostrar</h3>
          <FilterRow color="var(--primary)" label={t("appointments")} checked={showDeals} onChange={setShowDeals} />
          {showDeals && pipelines.length > 1 && (
            <div className="ml-4">
              {pipelines.map((item) => (
                <FilterRow
                  key={item.id}
                  color={colors.get(item.id) ?? PIPELINE_COLORS[0]}
                  label={item.name}
                  checked={!hidden.has(item.id)}
                  onChange={(checked) => setHidden((current) => {
                    const next = new Set(current);
                    if (checked) next.delete(item.id);
                    else next.add(item.id);
                    return next;
                  })}
                />
              ))}
            </div>
          )}
          <FilterRow color={MESSAGE_COLOR} label={t("scheduledMessages")} checked={showMessages} onChange={setShowMessages} />
          <p className="mt-2 px-2 text-xs leading-4 text-muted-foreground">{t("noTime")}</p>
        </div>
      </aside>

      <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card" aria-busy={loading}>
        {loading && <span className="cal-progress" aria-hidden />}
        {error && (
          <div role="alert" className="mx-5 mb-3 flex items-center justify-between gap-3 rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
            {t("loadError")}
            <button type="button" onClick={reload} className="shrink-0 font-semibold underline">{t("retry")}</button>
          </div>
        )}

        {view === "month" ? (
          <div key={slideKey} className={cn("flex min-h-0 flex-1 flex-col", slide)}>
            <div className="grid grid-cols-7 border-b border-border">
              {days.slice(0, 7).map((day) => <div key={toDateKey(day)} className="px-3 pb-2 text-[13px] text-muted-foreground">{weekday(day, locale)}</div>)}
            </div>
            <div className="grid min-h-0 flex-1 auto-rows-[minmax(104px,1fr)] grid-cols-7 overflow-y-auto">
              {days.map((day) => {
                const key = toDateKey(day);
                const list = byDay.get(key) ?? [];
                return (
                  <div key={key} onClick={() => setSlot(nextHour(day))}
                    className={cn("group/day min-w-0 cursor-pointer space-y-1 border-r border-b border-border p-1.5 transition-colors hover:bg-muted/50 [&:nth-child(7n)]:border-r-0", day.getMonth() !== date.getMonth() && "opacity-45")}>
                    <div className="flex items-center justify-between">
                      <button type="button" onClick={(e) => { e.stopPropagation(); goTo(day, "day"); }}
                        aria-label={day.toLocaleDateString(locale, { dateStyle: "full" })}
                        className={cn("flex size-7 items-center justify-center rounded-full text-sm tabular-nums hover:bg-muted", key === todayKey && "bg-primary font-semibold text-white hover:bg-primary-hover")}>{day.getDate()}</button>
                      <Plus className="mr-1 size-4 text-primary opacity-0 transition-opacity group-hover/day:opacity-100" aria-hidden />
                    </div>
                    {list.slice(0, 3).map((event) => eventNode(event, true))}
                    {list.length > 3 && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); goTo(day, "day"); }} className="px-2 text-xs font-medium text-muted-foreground hover:text-foreground">mais {list.length - 3}</button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]">
            <div className="sticky top-0 z-20 flex border-b border-border bg-card">
              <div className="w-16 shrink-0" />
              <div key={slideKey} className={cn("flex min-w-0 flex-1", slide)}>
                {days.map((day) => {
                  const isToday = toDateKey(day) === todayKey;
                  return (
                    <button key={toDateKey(day)} type="button" onClick={() => goTo(day, "day")}
                      aria-label={day.toLocaleDateString(locale, { dateStyle: "full" })}
                      className="flex min-w-0 flex-1 items-center gap-2 px-3 pb-2.5 text-left">
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-xl font-semibold tabular-nums", isToday && "bg-primary text-white")}>{day.getDate()}</span>
                      <span className={cn("truncate text-[13px]", isToday ? "font-semibold text-primary" : "text-muted-foreground")}>{isToday ? "hoje" : weekday(day, locale)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex">
              <div className="relative w-16 shrink-0" aria-hidden>
                {Array.from({ length: 24 }, (_, hour) => (
                  <div key={hour} className="h-16 pr-3 text-right text-[11px] tabular-nums text-muted-foreground">
                    {hour > 0 && <span className="relative -top-2">{String(hour).padStart(2, "0")}:00</span>}
                  </div>
                ))}
                {days.some((day) => toDateKey(day) === todayKey) && (
                  <span className="absolute right-1.5 z-10 -translate-y-1/2 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white" style={{ top: nowTop }}>{clock(now, locale)}</span>
                )}
              </div>
              <div key={slideKey} className={cn("flex min-w-0 flex-1", slide)}>
                {days.map((day) => {
                  const key = toDateKey(day);
                  const isToday = key === todayKey;
                  const hovered = hover && toDateKey(hover) === key ? hover : null;
                  return (
                    <div
                      key={key}
                      className={cn("cal-column relative min-w-0 flex-1 cursor-pointer border-l border-border", isToday && "cal-column-today")}
                      style={{ height: 24 * HOUR }}
                      onMouseMove={(e) => {
                        if ((e.target as HTMLElement).closest(".cal-event")) return;
                        const next = slotAt(day, e.clientY - e.currentTarget.getBoundingClientRect().top);
                        if (next.getTime() !== hover?.getTime()) setHover(next);
                      }}
                      onMouseLeave={() => setHover(null)}
                      onClick={(e) => setSlot(slotAt(day, e.clientY - e.currentTarget.getBoundingClientRect().top))}
                    >
                      {hovered && (
                        <span className="cal-ghost" style={{ top: (hovered.getHours() + hovered.getMinutes() / 60) * HOUR }}>
                          <Plus className="size-3.5" aria-hidden /> {clock(hovered, locale)}
                        </span>
                      )}
                      {positionEvents(byDay.get(key) ?? []).map(({ event, top, column, columns }) =>
                        eventNode(event, false, { top, left: `calc(${(column * 100) / columns}% + 3px)`, width: `calc(${100 / columns}% - 6px)` }),
                      )}
                      {isToday && <span className="cal-now" style={{ top: nowTop }} aria-hidden />}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>
      {accountId && (
        <ScheduleLeadDialog accountId={accountId} slot={slot} onClose={() => setSlot(null)} onSaved={() => { setSlot(null); reload(); }} />
      )}
    </div>
  );
}
