"use client";

import { useMemo, useRef, useState, ViewTransition, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { prefetchLead } from "@/lib/pipelines/lead-prefetch";
import { useAuth } from "@/hooks/use-auth";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  closestCorners,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { Deal, PipelineStage } from "@/types";
import {
  getMetaEventForStageType,
  type PipelineStageType,
} from "@/lib/pipelines/stage-type";
import type { PipelineCardField } from "@/lib/pipelines/card-fields";
import { PIPELINE_STAGE_COLOR_OPTIONS, PIPELINE_STAGE_NO_COLOR } from "@/lib/pipelines/stage-colors";
import { DealCard } from "./deal-card";
import { MobileDealCard } from "./mobile-deal-card";
import { MobileFunnelStages, MobileStageHeader, MoveStageSheet } from "./mobile-funnel";
import { useIsPhone } from "@/hooks/use-is-phone";
import { isPaidStageName } from "@/lib/pipelines/paid-stage";
import { ContractLight } from "@/components/contracts/contract-light";
import { isClosedStage, type ContractLightState } from "@/lib/contracts/active";
import { FileSignature } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BadgeDollarSign,
  BellRing,
  CalendarCheck,
  Check,
  CircleSlash2,
  Layers,
  MoreHorizontal,
  Plus,
  UserPlus,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useTranslations } from "next-intl";
import { useScheduledContacts } from "@/hooks/use-scheduled-contacts";
import { isFollowUpDueToday, isScheduledDateToday } from "@/lib/pipelines/follow-up";
import { compareBoardDeals } from "@/lib/pipelines/date-filter";

const STAGE_ROLE_OPTIONS: { type: PipelineStageType; icon: LucideIcon; tone: string }[] = [
  { type: "other", icon: Layers, tone: "bg-slate-500/10 text-slate-500" },
  { type: "lead", icon: UserPlus, tone: "bg-blue-500/10 text-blue-500" },
  { type: "qualified", icon: UserCheck, tone: "bg-cyan-500/10 text-cyan-600" },
  { type: "follow_up", icon: BellRing, tone: "bg-amber-500/10 text-amber-600" },
  { type: "schedule", icon: CalendarCheck, tone: "bg-violet-500/10 text-violet-500" },
  { type: "purchase", icon: BadgeDollarSign, tone: "bg-emerald-500/10 text-emerald-600" },
  { type: "disqualified", icon: UserX, tone: "bg-rose-500/10 text-rose-500" },
];

interface PipelineBoardProps {
  stages: PipelineStage[];
  deals: Deal[];
  visibleCardFields: PipelineCardField[];
  canEditStageColors: boolean;
  onStageColorChange: (stageId: string, color: string) => void;
  onStageTypeChange: (stageId: string, stageType: PipelineStageType) => void;
  onPaidLeadsOnlyChange?: (stageId: string, paidLeadsOnly: boolean) => void;
  onContractAutomationChange?: (stageId: string, enabled: boolean) => void;
  contractDealIds?: Set<string>;
  contractLights?: Map<string, ContractLightState>;
  /** Leads of any period: the active contracts filter ignores the dates. */
  allDeals?: Deal[];
  onDealMoved: (dealId: string, newStageId: string) => void;
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
  onEditLabels?: (deal: Deal) => void;
  onEditSchedule?: (deal: Deal) => void;
  onDismissAttention?: (deal: Deal) => void;
  /** Phone: the open stage, or null for the list of stages. */
  openStageId?: string | null;
  onOpenStage?: (stageId: string | null) => void;
  /** Phone: name of the period being shown ("Hoje"). */
  periodLabel?: string;
}

const ACTIVE_LIGHT: ContractLightState = { active: true, label: "Contrato ativo" };
const NO_CONTRACT: ContractLightState = { active: false, label: "Sem contrato ativo no CRM" };

function lightFor(lights: Map<string, ContractLightState> | undefined, deal: Deal, stage: PipelineStage) {
  return lights && isClosedStage(stage) ? lights.get(deal.id) ?? NO_CONTRACT : undefined;
}

const INITIAL_VISIBLE_DEALS = 6;
const DEALS_PER_REVEAL = 6;

export function PipelineBoard({
  stages,
  deals,
  visibleCardFields,
  canEditStageColors,
  onStageColorChange,
  onStageTypeChange,
  onPaidLeadsOnlyChange,
  onContractAutomationChange,
  contractDealIds,
  contractLights,
  allDeals,
  onDealMoved,
  onAddDeal,
  onEditDeal,
  onEditLabels,
  onEditSchedule,
  onDismissAttention,
  openStageId = null,
  onOpenStage,
  periodLabel = "",
}: PipelineBoardProps) {
  const [activeDealId, setActiveDealId] = useState<string | null>(null);
  const [movingDeal, setMovingDeal] = useState<Deal | null>(null);
  const [coarsePointer] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
  );
  const scheduledContacts = useScheduledContacts();

  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.position - b.position),
    [stages],
  );

  const dealsByStage = useMemo(() => {
    const map = new Map<string, Deal[]>();
    for (const stage of sortedStages) map.set(stage.id, []);
    for (const deal of deals) {
      const stage = sortedStages.find((item) => item.id === deal.stage_id);
      if (!stage) continue;
      if (stage.paid_leads_only && !deal.contact?.has_ad_referral) continue;
      const bucket = map.get(deal.stage_id);
      if (bucket) bucket.push(deal);
    }
    for (const stage of sortedStages) {
      const bucket = map.get(stage.id);
      if (!bucket) continue;
      bucket.sort((a, b) =>
        compareBoardDeals(
          {
            created_at: a.created_at,
            updated_at: a.updated_at,
            needs_attention: a.needs_attention,
            scheduled_date: a.scheduled_date,
            scheduled_time: a.scheduled_time,
            scheduled_due: isScheduledDateToday(a.scheduled_date),
            follow_up_due: isFollowUpDueToday(stage.stage_type, a.scheduled_date),
          },
          {
            created_at: b.created_at,
            updated_at: b.updated_at,
            needs_attention: b.needs_attention,
            scheduled_date: b.scheduled_date,
            scheduled_time: b.scheduled_time,
            scheduled_due: isScheduledDateToday(b.scheduled_date),
            follow_up_due: isFollowUpDueToday(stage.stage_type, b.scheduled_date),
          },
        ),
      );
    }
    return map;
  }, [sortedStages, deals]);

  const isPhone = useIsPhone();
  const Card = isPhone ? MobileDealCard : DealCard;

  const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 5 } });
  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  // Touch: long-press to drag, so scrolling and swiping between stages still work.
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } });
  const keyboardSensor = useSensor(KeyboardSensor);
  const sensors = useSensors(
    coarsePointer ? mouseSensor : pointerSensor,
    coarsePointer ? touchSensor : null,
    keyboardSensor,
  );

  const activeDeal = activeDealId
    ? (allDeals ?? deals).find((deal) => deal.id === activeDealId) ?? null
    : null;

  function handleDragStart(event: DragStartEvent) {
    setActiveDealId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDealId(null);
    const { active, over } = event;
    if (!over) return;
    const dealId = String(active.id);
    const targetStageId = String(over.id);
    const deal = (allDeals ?? deals).find((item) => item.id === dealId);
    if (!deal || deal.stage_id === targetStageId) return;
    if (!sortedStages.some((stage) => stage.id === targetStageId)) return;
    onDealMoved(dealId, targetStageId);
  }

  function handleDragCancel() {
    setActiveDealId(null);
  }

  if (isPhone) {
    const openStage = sortedStages.find((stage) => stage.id === openStageId) ?? null;
    const canMove = Boolean(onEditLabels);
    return (
      <>
        {openStage ? (
          <div key={openStage.id} className="crm-page-enter">
            <StageColumn
              stage={openStage}
              deals={dealsByStage.get(openStage.id) ?? []}
              visibleCardFields={visibleCardFields}
              canEditStageColors={canEditStageColors}
              onStageColorChange={onStageColorChange}
              onStageTypeChange={onStageTypeChange}
              onPaidLeadsOnlyChange={onPaidLeadsOnlyChange}
              onContractAutomationChange={onContractAutomationChange}
              contractDealIds={contractDealIds}
              contractLights={contractLights}
              allDeals={allDeals}
              onAddDeal={onAddDeal}
              onEditDeal={onEditDeal}
              onEditLabels={onEditLabels}
              onEditSchedule={onEditSchedule}
              onDismissAttention={onDismissAttention}
              onChangeStage={canMove ? setMovingDeal : undefined}
              scheduledContacts={scheduledContacts}
              phoneHeader={(menu) => (
                <MobileStageHeader
                  stages={sortedStages}
                  stage={openStage}
                  deals={dealsByStage.get(openStage.id) ?? []}
                  period={periodLabel}
                  onBack={() => onOpenStage?.(null)}
                  onOpenStage={(id) => onOpenStage?.(id)}
                  menu={menu}
                />
              )}
            />
          </div>
        ) : (
          <MobileFunnelStages
            stages={sortedStages}
            dealsByStage={dealsByStage}
            onOpenStage={(id) => onOpenStage?.(id)}
            renderDeal={(deal, stage) => (
              <DraggableDealCard
                deal={deal}
                visibleCardFields={visibleCardFields}
                onEdit={onEditDeal}
                onEditLabels={onEditLabels}
                onEditSchedule={onEditSchedule}
                onDismissAttention={onDismissAttention}
                onChangeStage={canMove ? setMovingDeal : undefined}
                hasScheduledMessage={!!deal.contact_id && scheduledContacts.has(deal.contact_id)}
                hasContract={contractDealIds?.has(deal.id) ?? false}
                contractLight={lightFor(contractLights, deal, stage)}
                scheduledDue={isScheduledDateToday(deal.scheduled_date)}
                followUpDue={isFollowUpDueToday(stage.stage_type, deal.scheduled_date)}
              />
            )}
          />
        )}
        <MoveStageSheet deal={movingDeal} stages={sortedStages} onClose={() => setMovingDeal(null)} onMove={onDealMoved} />
      </>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        className="pipeline-scroll flex gap-3 overflow-x-auto pb-3"
      >
        {sortedStages.map((stage) => (
          <StageColumn
            key={stage.id}
            stage={stage}
            deals={dealsByStage.get(stage.id) ?? []}
            visibleCardFields={visibleCardFields}
            canEditStageColors={canEditStageColors}
            onStageColorChange={onStageColorChange}
            onStageTypeChange={onStageTypeChange}
            onPaidLeadsOnlyChange={onPaidLeadsOnlyChange}
            onContractAutomationChange={onContractAutomationChange}
            contractDealIds={contractDealIds}
            contractLights={contractLights}
            allDeals={allDeals}
            onAddDeal={onAddDeal}
            onEditDeal={onEditDeal}
            onEditLabels={onEditLabels}
            onEditSchedule={onEditSchedule}
            onDismissAttention={onDismissAttention}
            scheduledContacts={scheduledContacts}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={null}>
        {activeDeal ? (
          <div className="opacity-90">
            <Card
              deal={activeDeal}
              visibleFields={visibleCardFields}
              onEdit={() => {}}
              isOverlay
              hasScheduledMessage={!!activeDeal.contact_id && scheduledContacts.has(activeDeal.contact_id)}
              scheduledDue={isScheduledDateToday(activeDeal.scheduled_date)}
              followUpDue={isFollowUpDueToday(
                sortedStages.find((stage) => stage.id === activeDeal.stage_id)?.stage_type,
                activeDeal.scheduled_date,
              )}
            />
          </div>
        ) : null}
      </DragOverlay>

      <style jsx>{`
        .pipeline-scroll {
          scroll-behavior: auto;
        }
        @media (hover: none), (pointer: coarse) {
          .pipeline-scroll::-webkit-scrollbar {
            height: 0;
            display: none;
          }
          .pipeline-scroll {
            scrollbar-width: none;
          }
        }
        @media (hover: hover) and (pointer: fine) {
          .pipeline-scroll {
            scrollbar-width: thin;
            scrollbar-color: var(--border) transparent;
          }
          .pipeline-scroll::-webkit-scrollbar {
            height: 8px;
          }
          .pipeline-scroll::-webkit-scrollbar-track {
            background: transparent;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb {
            background-color: var(--border);
            border-radius: 9999px;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb:hover {
            background-color: var(--muted-foreground);
          }
        }
      `}</style>
    </DndContext>
  );
}

function StageColumn({
  stage,
  deals: periodDeals,
  visibleCardFields,
  canEditStageColors,
  onStageColorChange,
  onStageTypeChange,
  onPaidLeadsOnlyChange,
  onContractAutomationChange,
  contractDealIds,
  contractLights,
  allDeals,
  onAddDeal,
  onEditDeal,
  onEditLabels,
  onEditSchedule,
  onDismissAttention,
  onChangeStage,
  scheduledContacts,
  phoneHeader,
}: {
  stage: PipelineStage;
  deals: Deal[];
  visibleCardFields: PipelineCardField[];
  canEditStageColors: boolean;
  onStageColorChange: (stageId: string, color: string) => void;
  onStageTypeChange: (stageId: string, stageType: PipelineStageType) => void;
  onPaidLeadsOnlyChange?: (stageId: string, paidLeadsOnly: boolean) => void;
  onContractAutomationChange?: (stageId: string, enabled: boolean) => void;
  contractDealIds?: Set<string>;
  contractLights?: Map<string, ContractLightState>;
  /** Leads of any period: the active contracts filter ignores the dates. */
  allDeals?: Deal[];
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
  onEditLabels?: (deal: Deal) => void;
  onEditSchedule?: (deal: Deal) => void;
  onDismissAttention?: (deal: Deal) => void;
  onChangeStage?: (deal: Deal) => void;
  scheduledContacts: Set<string>;
  /** Phone: replaces the column header and receives the settings menu. */
  phoneHeader?: (menu: ReactNode) => ReactNode;
}) {
  const t = useTranslations("Pipelines.board");
  const tStageType = useTranslations("Pipelines.stageTypes");
  const tStageHint = useTranslations("Pipelines.stageTypeHints");
  const currentType: PipelineStageType = stage.stage_type ?? "other";
  const currentRole = STAGE_ROLE_OPTIONS.find((option) => option.type === currentType);
  const currentMetaEvent = getMetaEventForStageType(currentType);
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_DEALS);
  // null = never touched, so the cards only animate after a choice.
  const [onlyActive, setOnlyActive] = useState<boolean | null>(null);
  const showLights = !!contractLights && isClosedStage(stage);
  const activeDeals = showLights
    ? (allDeals ?? periodDeals).filter((deal) => deal.stage_id === stage.id && contractLights.get(deal.id)?.active)
    : [];
  const filterActive = showLights && onlyActive === true;
  const deals = filterActive ? activeDeals : periodDeals;
  const visibleDeals = deals.slice(0, visibleCount);
  const hiddenCount = deals.length - visibleDeals.length;
  const isLeadColumn = currentType === "lead";

  const menu = canEditStageColors && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t("columnSettings", { stage: stage.name })}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground max-lg:size-11 max-lg:rounded-full max-lg:bg-[var(--m-tile)]"
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-3 pt-2 pb-1 text-xs">
                    {t("columnRole")}
                  </DropdownMenuLabel>
                  {STAGE_ROLE_OPTIONS.map(({ type }) => {
                    const selected = type === currentType;
                    const metaEvent = getMetaEventForStageType(type);
                    return (
                      <DropdownMenuItem
                        key={type}
                        title={metaEvent ? t("metaEvent", { event: metaEvent }) : undefined}
                        onClick={() => onStageTypeChange(stage.id, type)}
                        className={"cursor-pointer items-center gap-3"}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-sm leading-snug text-foreground">
                            {tStageType(type)}
                          </span>
                          <span className="truncate text-xs leading-snug text-muted-foreground">
                            {tStageHint(type)}
                          </span>
                        </span>
                        <Check className={`size-4 shrink-0 text-primary ${selected ? "opacity-100" : "opacity-0"}`} />
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="px-3 pt-2 pb-1 text-xs">
                    {t("columnColor")}
                  </DropdownMenuLabel>
                  <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
                    {PIPELINE_STAGE_COLOR_OPTIONS.map(({ name, value }) => {
                      const selected = stage.color?.toLowerCase() === value.toLowerCase();
                      return (
                        <DropdownMenuItem
                          key={value}
                          aria-label={t("selectColumnColor", { color: t(`colors.${name}`) })}
                          title={t(`colors.${name}`)}
                          onClick={() => onStageColorChange(stage.id, value)}
                          className="flex size-7 cursor-pointer items-center justify-center rounded-full p-0 focus:bg-muted"
                        >
                          <span
                            className={`size-[18px] rounded-full border border-black/10 transition-transform ${selected ? "ring-2 ring-primary ring-offset-2 ring-offset-popover" : "hover:scale-110"}`}
                            style={{ backgroundColor: value }}
                          />
                        </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuItem
                      aria-label={t("noColumnColor")}
                      title={t("noColumnColor")}
                      onClick={() => onStageColorChange(stage.id, PIPELINE_STAGE_NO_COLOR)}
                      className="flex size-7 cursor-pointer items-center justify-center rounded-full p-0 text-muted-foreground focus:bg-muted"
                    >
                      <CircleSlash2 className="size-[18px]" />
                    </DropdownMenuItem>
                  </div>
                </DropdownMenuGroup>
                {isLeadColumn && onPaidLeadsOnlyChange && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <div
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-sm outline-hidden select-none"
                        onClick={(event) => {
                          event.preventDefault();
                          onPaidLeadsOnlyChange(stage.id, !stage.paid_leads_only);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onPaidLeadsOnlyChange(stage.id, !stage.paid_leads_only);
                          }
                        }}
                        role="menuitemcheckbox"
                        aria-checked={Boolean(stage.paid_leads_only)}
                        tabIndex={0}
                      >
                        <span className="min-w-0 flex-1">{t("paidLeadsOnly")}</span>
                        <Switch
                          checked={Boolean(stage.paid_leads_only)}
                          onCheckedChange={(checked) =>
                            onPaidLeadsOnlyChange(stage.id, checked)
                          }
                          onClick={(event) => event.stopPropagation()}
                          aria-label={t("paidLeadsOnly")}
                        />
                      </div>
                    </DropdownMenuGroup>
                  </>
                )}
                {onContractAutomationChange && (currentType === "purchase" || isPaidStageName(stage.name)) && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <div
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-sm outline-hidden select-none"
                        onClick={(event) => {
                          event.preventDefault();
                          onContractAutomationChange(stage.id, !stage.contract_automation);
                        }}
                        role="menuitemcheckbox"
                        aria-checked={Boolean(stage.contract_automation)}
                        tabIndex={0}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <FileSignature className="size-4 text-indigo-600" />
                          <span className="flex flex-col">
                            <span>Ativar automação de contrato</span>
                            <span className="text-[11px] text-muted-foreground">Formulário, assinatura, Asaas e acesso</span>
                          </span>
                        </span>
                        <Switch
                          checked={Boolean(stage.contract_automation)}
                          onCheckedChange={(checked) => onContractAutomationChange(stage.id, checked)}
                          onClick={(event) => event.stopPropagation()}
                          aria-label="Ativar automação de contrato"
                        />
                      </div>
                    </DropdownMenuGroup>
                  </>
                )}
                {showLights && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup className="max-lg:hidden">
                      <div
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-sm outline-hidden select-none"
                        onClick={(event) => {
                          event.preventDefault();
                          setOnlyActive(!filterActive);
                        }}
                        role="menuitemcheckbox"
                        aria-checked={filterActive}
                        tabIndex={0}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span>Só contratos ativos ({activeDeals.length})</span>
                          <span className="text-[11px] text-muted-foreground">De qualquer período</span>
                        </span>
                        <Switch
                          checked={filterActive}
                          onCheckedChange={setOnlyActive}
                          onClick={(event) => event.stopPropagation()}
                          aria-label="Só contratos ativos"
                        />
                      </div>
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );

  return (
    <section className="flex w-full flex-col lg:shrink-0 lg:rounded-2xl lg:bg-card/70 lg:p-4 lg:w-[205px] lg:min-w-[190px] lg:max-w-[250px] lg:flex-1 lg:basis-[205px]">
      {phoneHeader?.(menu)}
      <header
        className="mb-3 flex items-center max-lg:hidden justify-between gap-2 lg:-mx-4 lg:-mt-4 lg:rounded-t-xl lg:border-b lg:border-border lg:min-h-[65px] lg:bg-[var(--stage-tint)] lg:px-4 lg:py-3"
        style={{ "--stage-tint": stage.color ? `${stage.color}14` : "transparent" } as CSSProperties}
      >
        <div className="flex min-w-0 items-center gap-2 max-lg:hidden">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full border border-black/10"
            style={{ backgroundColor: stage.color || "transparent" }}
          />
          <h3 className="min-w-0 break-words text-sm font-semibold text-foreground">
            {stage.name}
          </h3>
          {currentRole && currentType !== "other" && (
            <span
              title={
                currentMetaEvent
                  ? `${tStageType(currentType)} · ${t("metaEvent", { event: currentMetaEvent })}`
                  : tStageType(currentType)
              }
              className={`flex size-5 shrink-0 items-center justify-center rounded-md ${currentRole.tone}`}
            >
              <currentRole.icon className="size-3" />
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {showLights ? (
            // Same size as the other counters: the light says if only active contracts are shown.
            <button
              type="button"
              aria-pressed={filterActive}
              title={filterActive ? "Mostrando só contratos ativos. Clique para ver todos" : `Ver só contratos ativos (${activeDeals.length})`}
              onClick={() => setOnlyActive(!filterActive)}
              className="inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground max-lg:hidden"
            >
              <span aria-hidden className="contents">
                <ContractLight state={filterActive ? ACTIVE_LIGHT : NO_CONTRACT} />
              </span>
              {deals.length}
            </button>
          ) : (
            <span className="rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground max-lg:hidden">
              {deals.length}
            </span>
          )}
          {menu}
        </div>
      </header>

      {showLights && (
        <Segmented
          aria-label="Filtrar contratos"
          value={filterActive ? "active" : "all"}
          onChange={(value) => setOnlyActive(value === "active")}
          className="mt-3 h-12 lg:hidden"
          options={[
            { value: "all", label: "Todos" },
            {
              value: "active",
              title: "Contratos ativos, de qualquer período",
              label: (
                <span className="inline-flex items-center gap-2">
                  <ContractLight state={ACTIVE_LIGHT} />
                  Ativos <span className="tabular-nums">{activeDeals.length}</span>
                </span>
              ),
            },
          ]}
        />
      )}

      <div
        key={filterActive ? "active" : "all"}
        ref={setNodeRef}
        className={`${phoneHeader ? "mt-3" : ""} ${phoneHeader || onlyActive !== null ? "crm-stagger" : ""} flex flex-col gap-2.5 rounded-lg transition-colors lg:mt-3 lg:flex-1 lg:gap-2 ${
          isOver ? "bg-primary/5 outline outline-2 outline-dashed outline-primary outline-offset-2" : ""
        }`}
      >
        {deals.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-border py-8 text-xs text-muted-foreground max-lg:rounded-[28px] max-lg:border-0 max-lg:bg-[var(--m-tile)] max-lg:py-14 max-lg:text-sm">
            {filterActive ? (
              <span>Nenhum contrato ativo</span>
            ) : (
              <>
                <span className="lg:hidden">Nenhum lead nesta etapa</span>
                <span className="max-lg:hidden">{t("dropDealHere")}</span>
              </>
            )}
          </div>
        ) : (
          visibleDeals.map((deal) => (
            <DraggableDealCard
              key={deal.id}
              deal={deal}
              visibleCardFields={visibleCardFields}
              onEdit={onEditDeal}
              onEditLabels={onEditLabels}
              onEditSchedule={onEditSchedule}
              onDismissAttention={onDismissAttention}
              onChangeStage={onChangeStage}
              hasScheduledMessage={!!deal.contact_id && scheduledContacts.has(deal.contact_id)}
              hasContract={contractDealIds?.has(deal.id) ?? false}
              contractLight={lightFor(contractLights, deal, stage)}
              scheduledDue={isScheduledDateToday(deal.scheduled_date)}
              followUpDue={isFollowUpDueToday(stage.stage_type, deal.scheduled_date)}
            />
          ))
        )}
      </div>

      {hiddenCount > 0 || visibleCount > INITIAL_VISIBLE_DEALS ? (
        <div className="mt-2 flex min-h-7 items-center justify-between gap-2 px-1 text-xs">
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setVisibleCount((count) => count + DEALS_PER_REVEAL)}
              className="min-w-0 truncate text-left font-medium text-primary hover:underline max-lg:min-h-11 max-lg:text-sm"
            >
              {t("showMore", { count: hiddenCount })}
            </button>
          ) : <span />}
          {visibleCount > INITIAL_VISIBLE_DEALS && (
            <button
              type="button"
              onClick={() => setVisibleCount(INITIAL_VISIBLE_DEALS)}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              {t("showLess")}
            </button>
          )}
        </div>
      ) : null}

      <Button
        variant="ghost"
        size="sm"
        onClick={() => onAddDeal(stage.id)}
        className="mt-2 w-full justify-start border border-dashed border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground max-lg:hidden"
      >
        <Plus className="mr-1 h-3 w-3" />
        {t("addDeal")}
      </Button>
    </section>
  );
}

function DraggableDealCard({
  deal,
  visibleCardFields,
  onEdit,
  onEditLabels,
  onEditSchedule,
  onDismissAttention,
  onChangeStage,
  hasScheduledMessage,
  hasContract = false,
  contractLight,
  scheduledDue,
  followUpDue,
}: {
  deal: Deal;
  visibleCardFields: PipelineCardField[];
  onEdit: (deal: Deal) => void;
  onEditLabels?: (deal: Deal) => void;
  onEditSchedule?: (deal: Deal) => void;
  onDismissAttention?: (deal: Deal) => void;
  onChangeStage?: (deal: Deal) => void;
  hasScheduledMessage: boolean;
  hasContract?: boolean;
  contractLight?: ContractLightState;
  scheduledDue: boolean;
  followUpDue: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: deal.id,
  });
  const router = useRouter();
  const isPhone = useIsPhone();
  const Card = isPhone ? MobileDealCard : DealCard;
  const { accountId } = useAuth();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Resting the pointer on a card loads the lead page ahead of the click,
  // so opening it is one smooth movement with the page already complete.
  const warmLead = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      router.prefetch(`/pipelines/${deal.id}`);
      if (accountId) prefetchLead(accountId, deal.id, deal.contact_id);
    }, 120);
  };
  const coolLead = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={{ opacity: isDragging ? 0.3 : 1, touchAction: isPhone ? "manipulation" : "none" }}
    >
      {/* Same name as the lead page: the card grows into it and shrinks back. */}
      <ViewTransition name={`deal-${deal.id}`} share="deal-morph" default="none">
        <div onPointerEnter={warmLead} onPointerLeave={coolLead} onFocus={warmLead}>
          <Card
            deal={deal}
            visibleFields={visibleCardFields}
            onEdit={onEdit}
            onEditLabels={onEditLabels}
            onEditSchedule={onEditSchedule}
            onDismissAttention={onDismissAttention}
            onChangeStage={onChangeStage}
            hasScheduledMessage={hasScheduledMessage}
            hasContract={hasContract}
            contractLight={contractLight}
            scheduledDue={scheduledDue}
            followUpDue={followUpDue}
          />
        </div>
      </ViewTransition>
    </div>
  );
}
