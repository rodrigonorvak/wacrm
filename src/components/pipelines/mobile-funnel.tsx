"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BadgeDollarSign,
  BellRing,
  CalendarCheck,
  Check,
  ChevronRight,
  Layers,
  Search,
  Trophy,
  UserCheck,
  UserPlus,
  UserX,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Deal, PipelineStage } from "@/types";
import type { PipelineStageType } from "@/lib/pipelines/stage-type";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { isScheduledDateToday } from "@/lib/pipelines/follow-up";
import { isPaidStageName } from "@/lib/pipelines/paid-stage";
import { cn } from "@/lib/utils";

const ICONS: Record<PipelineStageType, LucideIcon> = {
  other: Layers,
  lead: UserPlus,
  qualified: UserCheck,
  follow_up: BellRing,
  schedule: CalendarCheck,
  purchase: BadgeDollarSign,
  disqualified: UserX,
};

const isWon = (stage: PipelineStage) => stage.stage_type === "purchase" || isPaidStageName(stage.name);
const stageColor = (stage: PipelineStage) => stage.color || "#8a8a93";

const shortMoney = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: value >= 100_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 100_000 ? 1 : 0,
  }).format(value);

const leadCount = (total: number) => `${total} ${total === 1 ? "lead" : "leads"}`;
const sumOf = (deals: Deal[]) => deals.reduce((sum, deal) => sum + (deal.value ?? 0), 0);

function StageIcon({ stage, className }: { stage: PipelineStage; className?: string }) {
  const Icon = ICONS[stage.stage_type ?? "other"] ?? Layers;
  const color = stageColor(stage);
  return (
    <span
      className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", className)}
      style={{
        backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
        color: `color-mix(in srgb, ${color} 78%, var(--foreground))`,
      }}
    >
      <Icon className="size-5" strokeWidth={1.9} />
    </span>
  );
}

function Summary({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-[22px] px-3.5 py-3", highlight ? "bg-primary text-white" : "bg-[var(--m-tile)] text-foreground")}>
      <p className={cn("truncate text-[12px]", highlight ? "text-white/85" : "text-muted-foreground")}>{label}</p>
      <p className="mt-1 truncate text-[18px] leading-tight font-semibold tracking-tight tabular-nums">{value}</p>
    </div>
  );
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Every stage of the funnel from top to bottom; a tap opens its leads. */
export function MobileFunnelStages({
  stages,
  dealsByStage,
  onOpenStage,
  renderDeal,
}: {
  stages: PipelineStage[];
  dealsByStage: Map<string, Deal[]>;
  onOpenStage: (stageId: string) => void;
  renderDeal: (deal: Deal, stage: PipelineStage) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const all = useMemo(() => stages.flatMap((stage) => dealsByStage.get(stage.id) ?? []), [stages, dealsByStage]);
  const waiting = all.filter((deal) => deal.needs_attention).length;

  const query = plain(search.trim());
  const digits = query.replace(/\D/g, "");
  const found = query
    ? all.filter((deal) => {
        const contact = deal.contact;
        const text = plain([deal.title, contact?.name, contact?.company, contact?.email].filter(Boolean).join(" "));
        return text.includes(query) || (digits.length >= 3 && (contact?.phone ?? "").replace(/\D/g, "").includes(digits));
      })
    : [];

  return (
    <div className="space-y-3">
      <div className="crm-stagger grid grid-cols-[1.35fr_0.8fr_1fr] gap-2">
        <Summary highlight label="Valor" value={shortMoney(sumOf(all))} />
        <Summary label="Leads" value={String(all.length)} />
        <Summary label="Aguardando" value={String(waiting)} />
      </div>

      <div className="relative">
        <Search className="absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por nome ou telefone"
          aria-label="Buscar lead"
          className="h-12 w-full rounded-full bg-[var(--m-tile)] pr-12 pl-11 text-[16px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/50"
        />
        {search && (
          <button type="button" aria-label="Limpar busca" onClick={() => setSearch("")} className="absolute top-0 right-0 flex size-12 items-center justify-center text-muted-foreground">
            <X className="size-[18px]" />
          </button>
        )}
      </div>

      {query ? (
        <div className="space-y-2.5">
          <p className="px-1 text-[13px] text-muted-foreground">{leadCount(found.length)}</p>
          {found.slice(0, 30).map((deal) => {
            const stage = stages.find((item) => item.id === deal.stage_id);
            return stage ? <div key={deal.id}>{renderDeal(deal, stage)}</div> : null;
          })}
          {found.length === 0 && <p className="py-10 text-center text-[14px] text-muted-foreground">Nenhum lead encontrado.</p>}
        </div>
      ) : (
        <ol className="crm-stagger relative space-y-2.5 pt-1">
          {stages.map((stage, index) => {
            const deals = dealsByStage.get(stage.id) ?? [];
            const total = sumOf(deals);
            const pending = deals.filter((deal) => deal.needs_attention).length;
            const today = deals.filter((deal) => isScheduledDateToday(deal.scheduled_date)).length;
            const hints = [
              total > 0 ? shortMoney(total) : null,
              today > 0 ? `${today} para hoje` : null,
            ].filter(Boolean);
            const color = stageColor(stage);
            return (
              <li key={stage.id} className="relative pl-6">
                {/* The path from the first stage to the last. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute left-[5px] w-0.5 bg-[var(--m-tile)]",
                    index === 0 ? "top-1/2" : "-top-2.5",
                    index === stages.length - 1 ? "bottom-1/2" : "bottom-0",
                  )}
                />
                <span aria-hidden="true" className="absolute top-1/2 left-0 size-3 -translate-y-1/2 rounded-full ring-4 ring-[var(--m-sheet)]" style={{ backgroundColor: color }} />
                <button
                  type="button"
                  onClick={() => onOpenStage(stage.id)}
                  className="flex min-h-[72px] w-full items-center gap-3 rounded-[24px] bg-[var(--m-tile)] py-3 pr-3 pl-3.5 text-left transition-transform active:scale-[0.985] [-webkit-tap-highlight-color:transparent]"
                >
                  <StageIcon stage={stage} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[16px] leading-tight font-semibold text-foreground">{stage.name}</span>
                    {(pending > 0 || hints.length > 0) && (
                      <span className="mt-1 block truncate text-[13px] text-muted-foreground tabular-nums">
                        {pending > 0 && <span className="font-medium text-[var(--m-pink-text)]">{pending} aguardando</span>}
                        {pending > 0 && hints.length > 0 && " · "}
                        {hints.join(" · ")}
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-[13px] font-semibold tabular-nums",
                      deals.length === 0 && "bg-[var(--m-inner)] text-muted-foreground",
                    )}
                    style={
                      deals.length > 0
                        ? { backgroundColor: `color-mix(in srgb, ${color} 20%, transparent)`, color: `color-mix(in srgb, ${color} 70%, var(--foreground))` }
                        : undefined
                    }
                  >
                    {deals.length}
                  </span>
                  <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Top of an open stage: back, name and one numbered circle per stage. */
export function MobileStageHeader({
  stages,
  stage,
  deals,
  period,
  onBack,
  onOpenStage,
  menu,
}: {
  stages: PipelineStage[];
  stage: PipelineStage;
  deals: Deal[];
  period: string;
  onBack: () => void;
  onOpenStage: (stageId: string) => void;
  menu: ReactNode;
}) {
  const total = sumOf(deals);
  return (
    <div className="space-y-4 pb-1">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Voltar para as etapas" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--m-tile)] text-foreground active:scale-95">
          <ArrowLeft className="size-5" strokeWidth={1.9} />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] leading-tight font-semibold tracking-tight text-foreground">{stage.name}</h2>
          <p className="truncate text-[13px] text-muted-foreground tabular-nums">
            {[leadCount(deals.length), total > 0 ? shortMoney(total) : null, period].filter(Boolean).join(" · ")}
          </p>
        </div>
        {menu}
      </div>
      <nav aria-label="Etapas" className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-2">
        {stages.map((item, index) => {
          const active = item.id === stage.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.name}
              aria-current={active ? "step" : undefined}
              onClick={() => onOpenStage(item.id)}
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold tabular-nums transition-[transform,background-color] active:scale-90",
                active ? "scale-110 bg-primary text-white" : "bg-[var(--m-tile)] text-muted-foreground",
              )}
            >
              {isWon(item) ? <Trophy className="size-4" strokeWidth={2} /> : index + 1}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

/** Moves a lead: the stages in order, top to bottom. */
export function MoveStageSheet({
  deal,
  stages,
  onClose,
  onMove,
}: {
  deal: Deal | null;
  stages: PipelineStage[];
  onClose: () => void;
  onMove: (dealId: string, stageId: string) => void;
}) {
  return (
    <Sheet open={deal !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[80dvh] gap-0 rounded-t-[32px] !border-0 lg:hidden">
        <div className="px-5 pt-5 pb-3">
          <SheetTitle className="text-[20px] font-semibold">Mudar etapa</SheetTitle>
          <p className="mt-0.5 truncate text-[14px] text-muted-foreground">{deal?.title}</p>
        </div>
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-5 pb-[calc(24px+env(safe-area-inset-bottom))]">
          {stages.map((stage) => {
            const current = stage.id === deal?.stage_id;
            return (
              <li key={stage.id}>
                <button
                  type="button"
                  disabled={current}
                  onClick={() => {
                    if (deal) onMove(deal.id, stage.id);
                    onClose();
                  }}
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-[22px] bg-[var(--m-tile)] px-3.5 py-2 text-left active:scale-[0.985]"
                >
                  <StageIcon stage={stage} className="size-10" />
                  <span className="min-w-0 flex-1 text-[15px] font-medium text-foreground">{stage.name}</span>
                  {current && (
                    <span className="flex items-center gap-1 text-[13px] font-medium text-primary">
                      <Check className="size-4" strokeWidth={2.4} /> Atual
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
