"use client";

import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  Activity,
  ArrowUpRight,
  BadgeDollarSign,
  BellRing,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  Clock,
  FileCheck2,
  FilePenLine,
  FileSignature,
  FileText,
  HandCoins,
  Layers,
  Leaf,
  ListOrdered,
  MailOpen,
  Megaphone,
  MessageSquare,
  Minus,
  Pencil,
  Plus,
  Send,
  UserCheck,
  UserPlus,
  UserX,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useIsMaster } from "@/hooks/use-is-master";
import type { ConversationsSeriesPoint, MetricsBundle, PipelineDonutData } from "@/lib/dashboard/types";
import {
  HOME_BLOCKS,
  contractSummaryLoader,
  defaultHomeBlocks,
  loadHomeStages,
  resolveHomeBlock,
  saveHomeBlocks,
  savedHomeBlocks,
  stageBlockId,
  type HomeBlockDefinition,
  type HomeBlockId,
  type HomeBlockValue,
  type HomeStage,
} from "@/lib/dashboard/home-blocks";
import { createClient } from "@/lib/supabase/client";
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

const ICONS: Record<string, LucideIcon> = {
  contacts_today: UserPlus,
  leads_month: CalendarDays,
  mql_today: UserCheck,
  mql_month: UserCheck,
  ad_leads_today: Megaphone,
  organic_leads_today: Leaf,
  awaiting_reply: BellRing,
  disqualified_month: UserX,
  meetings_today: CalendarClock,
  meetings_week: CalendarDays,
  sales_month: BadgeDollarSign,
  sales_value_month: Wallet,
  payments_due: HandCoins,
  contracts_sent: FileSignature,
  contracts_form: FileText,
  contracts_waiting: FilePenLine,
  contracts_signed: FileCheck2,
  open_conversations: MessageSquare,
  unread_conversations: MailOpen,
  messages_today: Send,
  funnel_value: Wallet,
  messages_chart: ChartColumn,
  stages_chart: ListOrdered,
  response_time: Clock,
  activity: Activity,
};
const iconOf = (id: HomeBlockId): LucideIcon => ICONS[id] ?? Layers;

function StatTile({
  block,
  result,
  currency,
  alt,
}: {
  block: HomeBlockDefinition;
  /** Undefined while loading, null when it could not be loaded. */
  result: HomeBlockValue | null | undefined;
  currency: string;
  alt: boolean;
}) {
  return (
    <Link
      href={block.href}
      draggable={false}
      className={cn(
        "flex h-full min-h-[132px] flex-col justify-between rounded-[28px] p-4 transition-transform active:scale-[0.98]",
        alt ? "bg-[var(--m-tile-alt)] text-[var(--m-tile-alt-foreground)]" : "bg-card text-foreground",
      )}
    >
      <span className="flex items-start justify-between gap-1">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", alt ? "bg-[#fff]" : "bg-muted")}>
          {createElement(iconOf(block.id), { className: "size-[18px]", strokeWidth: 1.9 })}
        </span>
        {result?.delta !== undefined && <DeltaChip value={result.delta} alt={alt} />}
      </span>
      <span className="mt-3 block">
        {result === undefined ? (
          <span className={cn("block h-8 w-14 animate-pulse rounded-lg", alt ? "bg-black/10" : "bg-muted")} />
        ) : (
          <span className={cn("block truncate leading-none font-semibold tracking-tight tabular-nums", block.money ? "text-[21px] leading-8" : "text-[32px]")}>
            {result === null ? "—" : block.money ? formatCurrency(result.value, currency) : result.value.toLocaleString("pt-BR")}
          </span>
        )}
        <span className={cn("mt-1.5 line-clamp-2 block text-[13px]", alt ? "text-[var(--m-tile-alt-muted)]" : "text-muted-foreground")}>
          {block.label}
        </span>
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

function FunnelValueCard({ metrics, pipeline, currency }: { metrics: MetricsBundle | null; pipeline: PipelineDonutData | null; currency: string }) {
  if (!metrics) return <Skeleton className="h-[176px]" />;
  const bars = (pipeline?.stages ?? []).slice(0, 8);
  const maxDeals = Math.max(1, ...bars.map((stage) => stage.dealCount));
  return (
    <Link
      href="/pipelines?date=max"
      draggable={false}
      className="relative block overflow-hidden rounded-[32px] bg-primary p-5 text-white transition-transform active:scale-[0.99]"
    >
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
  );
}

function StagesCard({ pipeline }: { pipeline: PipelineDonutData | null }) {
  if (!pipeline) return <Skeleton className="h-[240px]" />;
  const maxDeals = Math.max(1, ...pipeline.stages.map((stage) => stage.dealCount));
  return (
    <section className="rounded-[28px] bg-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-semibold text-foreground">Leads por etapa</h3>
        <Link href="/pipelines?date=max" draggable={false} className="text-[13px] font-semibold text-primary">
          Ver funil
        </Link>
      </div>
      {pipeline.stages.length === 0 && <p className="mt-3 text-[14px] text-muted-foreground">Nenhuma etapa com leads.</p>}
      <ul className="mt-4 space-y-3.5">
        {pipeline.stages.map((stage) => (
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
  );
}

/** Holds one block: long press starts editing, then it can be dragged or removed. */
function BlockFrame({
  block,
  editing,
  onRemove,
  children,
}: {
  block: HomeBlockDefinition;
  editing: boolean;
  onRemove: () => void;
  children: ReactNode;
}) {
  const drag = useDraggable({ id: block.id });
  const { setNodeRef: setDropRef } = useDroppable({ id: block.id });
  const { setNodeRef: setDragRef } = drag;
  const setRef = useCallback(
    (node: HTMLElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );
  return (
    <div
      ref={setRef}
      data-block={block.id}
      className={cn("m-hold relative min-w-0", block.size === "wide" && "col-span-2", drag.isDragging && "opacity-25")}
      onContextMenu={(event) => event.preventDefault()}
      {...drag.listeners}
    >
      <div
        className={cn("h-full", editing && "m-jiggle")}
        data-wide={block.size === "wide"}
        // While editing, a tap never opens the block.
        onClickCapture={(event) => {
          if (!editing) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
      </div>
      {editing && (
        <button
          type="button"
          aria-label={`Remover ${block.label}`}
          onClick={onRemove}
          onPointerDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          className="absolute -top-2.5 -left-2.5 z-10 flex size-11 items-center justify-center"
        >
          <span className="flex size-7 items-center justify-center rounded-full bg-[#3a3a3d] text-white shadow-md ring-2 ring-[var(--background)]">
            <Minus className="size-4" strokeWidth={3} />
          </span>
        </button>
      )}
    </div>
  );
}

/** The other blocks slide to their new place when the order changes. */
function useSlide(order: string) {
  const ref = useRef<HTMLDivElement | null>(null);
  const places = useRef(new Map<string, { x: number; y: number }>());
  const lastOrder = useRef(order);
  useLayoutEffect(() => {
    const moved = lastOrder.current !== order && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lastOrder.current = order;
    const next = new Map<string, { x: number; y: number }>();
    for (const node of ref.current?.querySelectorAll<HTMLElement>(":scope > [data-block]") ?? []) {
      const id = node.dataset.block!;
      const place = { x: node.offsetLeft, y: node.offsetTop };
      const before = places.current.get(id);
      next.set(id, place);
      if (moved && before && (before.x !== place.x || before.y !== place.y)) {
        node.animate(
          [{ transform: `translate(${before.x - place.x}px, ${before.y - place.y}px)` }, { transform: "none" }],
          { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
      }
    }
    places.current = next;
  });
  return ref;
}

const underPointer: CollisionDetection = (args) => (args.pointerCoordinates ? pointerWithin(args) : closestCenter(args));

function AddBlocksSheet({
  open,
  onOpenChange,
  blocks,
  stages,
  isMaster,
  onToggle,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocks: HomeBlockId[];
  stages: HomeStage[];
  isMaster: boolean;
  onToggle: (id: HomeBlockId) => void;
  onReset: () => void;
}) {
  const groups = useMemo(() => {
    const result = new Map<string, { id: HomeBlockId; label: string; hint?: string }[]>();
    for (const block of HOME_BLOCKS) {
      if (block.masterOnly && !isMaster) continue;
      result.set(block.group, [...(result.get(block.group) ?? []), { id: block.id, label: block.label }]);
    }
    for (const stage of stages) {
      const key = `Etapas · ${stage.pipeline?.name ?? "Funil"}`;
      result.set(key, [...(result.get(key) ?? []), { id: stageBlockId(stage.id), label: stage.name, hint: "Leads nesta etapa agora" }]);
    }
    return [...result];
  }, [stages, isMaster]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[82dvh] gap-0 rounded-t-[32px] !border-0 lg:hidden">
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
          <SheetTitle className="text-[20px] font-semibold">Blocos do Início</SheetTitle>
          <button type="button" onClick={() => onOpenChange(false)} className="h-10 rounded-full bg-primary px-5 text-[14px] font-semibold text-white">
            Pronto
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(24px+env(safe-area-inset-bottom))]">
          {groups.map(([title, items]) => (
            <section key={title} className="pt-3">
              <h3 className="pb-2 text-[13px] font-medium text-muted-foreground">{title}</h3>
              <ul className="overflow-hidden rounded-[22px] bg-[var(--m-tile)]">
                {items.map((item) => {
                  const added = blocks.includes(item.id);
                  const Icon = iconOf(item.id);
                  return (
                    <li key={item.id} className="border-b border-border last:border-0">
                      <button type="button" aria-pressed={added} onClick={() => onToggle(item.id)} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left">
                        <Icon className="size-[19px] shrink-0 text-muted-foreground" strokeWidth={1.9} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] text-foreground">{item.label}</span>
                          {item.hint && <span className="block text-[12px] text-muted-foreground">{item.hint}</span>}
                        </span>
                        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", added ? "bg-primary text-white" : "bg-[var(--m-inner)] text-foreground")}>
                          {added ? <Check className="size-4" strokeWidth={2.6} /> : <Plus className="size-4" strokeWidth={2.4} />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <button type="button" onClick={onReset} className="mt-5 h-12 w-full rounded-full text-[14px] font-medium text-muted-foreground">
            Voltar para os blocos originais
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Phone home: blocks the user chooses, reorders and removes by holding them. */
export function MobileHome({
  name,
  metrics,
  pipeline,
  series,
  range,
  onRangeChange,
  currency,
  responseTime,
  activity,
}: {
  name: string;
  metrics: MetricsBundle | null;
  pipeline: PipelineDonutData | null;
  series: ConversationsSeriesPoint[] | null;
  range: RangeDays;
  onRangeChange: (range: RangeDays) => void;
  currency: string;
  responseTime: ReactNode;
  activity: ReactNode;
}) {
  const { user, accountId } = useAuth();
  const isMaster = useIsMaster();
  const [edited, setEdited] = useState<{ accountId: string | null; blocks: HomeBlockId[] | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draggingId, setDraggingId] = useState<HomeBlockId | null>(null);
  const [stages, setStages] = useState<HomeStage[] | null>(null);
  const [values, setValues] = useState<Record<HomeBlockId, HomeBlockValue | null>>({});
  const requested = useRef(new Set<HomeBlockId>());
  const lastOver = useRef<HomeBlockId | null>(null);
  const unsaved = useRef<{ blocks: HomeBlockId[] | null } | null>(null);

  const own = edited && edited.accountId === accountId ? edited.blocks : savedHomeBlocks(user, accountId);
  const blocks = useMemo(() => own ?? defaultHomeBlocks(isMaster), [own, isMaster]);
  const visible = blocks
    .map((id) => resolveHomeBlock(id, stages ?? [], isMaster))
    .filter((block): block is HomeBlockDefinition => block !== null);

  useEffect(() => {
    let alive = true;
    loadHomeStages(createClient())
      .then((list) => alive && setStages(list))
      .catch((error) => {
        console.error("[home] stages failed:", error);
        if (alive) setStages([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Each block loads its own number once; a failed one shows a dash.
  const wanted = visible.filter((block) => block.load).map((block) => block.id).join(",");
  useEffect(() => {
    if (!stages) return;
    const context = { db: createClient(), stages, contracts: contractSummaryLoader() };
    for (const id of wanted.split(",").filter(Boolean)) {
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      resolveHomeBlock(id, stages, true)
        ?.load?.(context)
        .catch((error) => {
          console.error(`[home] ${id} failed:`, error);
          return null;
        })
        .then((value) => setValues((previous) => ({ ...previous, [id]: value })));
    }
  }, [wanted, stages]);

  const save = useCallback(async () => {
    const pending = unsaved.current;
    if (!pending || !user || !accountId) return;
    unsaved.current = null;
    const saved = await saveHomeBlocks(createClient(), user, accountId, pending.blocks).catch(() => false);
    if (!saved) toast.error("Não foi possível salvar os blocos. Tente de novo.");
  }, [user, accountId]);

  // Leaving the page in the middle of an edit keeps the changes.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => () => void saveRef.current(), []);

  const change = (next: HomeBlockId[] | null) => {
    unsaved.current = { blocks: next };
    setEdited({ accountId, blocks: next });
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: editing ? { distance: 6 } : { delay: 450, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: editing ? 130 : 450, tolerance: 8 } }),
  );

  const onDragStart = (event: DragStartEvent) => {
    if (!editing) navigator.vibrate?.(15);
    setEditing(true);
    lastOver.current = null;
    setDraggingId(String(event.active.id));
  };
  const onDragOver = (event: DragOverEvent) => {
    const active = String(event.active.id);
    const over = event.over ? String(event.over.id) : null;
    if (over === lastOver.current) return;
    lastOver.current = over;
    if (!over || over === active) return;
    const next = blocks.filter((id) => id !== active);
    const target = blocks.indexOf(over);
    next.splice(target, 0, active);
    change(next);
  };
  const endDrag = () => setDraggingId(null);

  const grid = useSlide(visible.map((block) => block.id).join(","));

  const content = (block: HomeBlockDefinition, alt: boolean): ReactNode => {
    switch (block.id) {
      case "funnel_value":
        return <FunnelValueCard metrics={metrics} pipeline={pipeline} currency={currency} />;
      case "messages_chart":
        return <MessagesCard points={series} range={range} onRangeChange={onRangeChange} />;
      case "stages_chart":
        return <StagesCard pipeline={pipeline} />;
      case "response_time":
        return responseTime;
      case "activity":
        return activity;
      default: {
        const result = block.fromMetrics ? (metrics ? block.fromMetrics(metrics) : undefined) : values[block.id];
        return <StatTile block={block} result={result} currency={currency} alt={alt} />;
      }
    }
  };

  // Two tiles per row: the tint alternates like a chess board.
  const smallIds = visible.filter((block) => block.size === "small").map((block) => block.id);
  const isAlt = (block: HomeBlockDefinition) => [1, 2].includes(smallIds.indexOf(block.id) % 4);
  const dragging = visible.find((block) => block.id === draggingId) ?? null;

  return (
    <div className="lg:hidden">
      <div className="pb-4">
        <p className="text-[15px] text-muted-foreground">{greeting()}</p>
        <h2 className="truncate text-[32px] leading-tight font-normal tracking-tight text-foreground">{name}</h2>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={endDrag}
        onDragCancel={endDrag}
      >
        <div ref={grid} className="crm-stagger relative grid grid-flow-dense grid-cols-2 gap-3">
          {visible.map((block) => (
            <BlockFrame key={block.id} block={block} editing={editing} onRemove={() => change(blocks.filter((id) => id !== block.id))}>
              {content(block, isAlt(block))}
            </BlockFrame>
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
          {dragging ? (
            <div className="pointer-events-none h-full scale-[1.04] rounded-[30px] shadow-[0_18px_44px_rgb(0_0_0_/_28%)]">
              {content(dragging, isAlt(dragging))}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {visible.length === 0 && <p className="py-12 text-center text-[15px] text-muted-foreground">Nenhum bloco no Início.</p>}

      {!editing && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mx-auto mt-5 flex h-11 items-center gap-2 rounded-full bg-card px-5 text-[14px] font-medium text-foreground active:scale-95"
        >
          <Pencil className="size-4" strokeWidth={1.9} /> Editar blocos
        </button>
      )}
      {editing && (
        <div
          className="crm-edit-bar fixed inset-x-4 z-40 mx-auto flex max-w-md gap-2"
          style={{ bottom: "calc(84px + env(safe-area-inset-bottom))" } as CSSProperties}
        >
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--m-bar)] text-[14px] font-semibold text-foreground shadow-[0_10px_28px_rgb(0_0_0_/_18%)] backdrop-blur-xl active:scale-95"
          >
            <Plus className="size-[18px]" strokeWidth={2.2} /> Adicionar bloco
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              void save();
            }}
            className="flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[14px] font-semibold text-white shadow-[0_10px_28px_rgb(0_0_0_/_18%)] active:scale-95"
          >
            <Check className="size-[18px]" strokeWidth={2.4} /> Concluir
          </button>
        </div>
      )}

      <AddBlocksSheet
        open={adding}
        onOpenChange={setAdding}
        blocks={visible.map((block) => block.id)}
        stages={stages ?? []}
        isMaster={isMaster}
        onToggle={(id) => change(blocks.includes(id) ? blocks.filter((item) => item !== id) : [...blocks, id])}
        onReset={() => change(null)}
      />
    </div>
  );
}
