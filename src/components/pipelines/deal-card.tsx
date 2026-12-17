"use client";

import type { Deal } from "@/types";
import { ContractLight } from "@/components/contracts/contract-light";
import type { ContractLightState } from "@/lib/contracts/active";
import { BellOff, CalendarClock, CalendarDays, Clock, ExternalLink, MessageCircle, Pencil, StickyNote, Tag, FileSignature } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { formatScheduledDate } from "@/lib/schedule-date";
import { attentionCaption } from "@/lib/automations/lead-silence";
import { PaymentDueBadge } from "@/components/pipelines/payment-agreement";
import { visibleLeadSource } from "@/lib/integrations/source-display";
import { AdSourceBadge } from "@/components/inbox/ad-source-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type DealCardField = "company" | "phone" | "email" | "assignee";

export interface DealCardProps {
  deal: Deal;
  visibleFields?: DealCardField[];
  onEdit: (deal: Deal) => void;
  onEditLabels?: (deal: Deal) => void;
  onEditSchedule?: (deal: Deal) => void;
  onDismissAttention?: (deal: Deal) => void;
  /** Phone only: opens the stage picker (the computer drags the card). */
  onChangeStage?: (deal: Deal) => void;
  isOverlay?: boolean;
  hasScheduledMessage?: boolean;
  /** Lead has a contract in the contract automation (form icon). */
  hasContract?: boolean;
  /** Closed column: green light = active contract, off = expired or none. */
  contractLight?: ContractLightState;
  /** Appointment falls on today — glow + priority badge (any stage). */
  scheduledDue?: boolean;
  /** Follow-up stage due today — more specific badge than scheduledDue. */
  followUpDue?: boolean;
}

export function DealCard({
  deal,
  visibleFields = ["company"],
  onEdit,
  onEditLabels,
  onEditSchedule,
  onDismissAttention,
  isOverlay,
  hasScheduledMessage = false,
  hasContract = false,
  contractLight,
  scheduledDue = false,
  followUpDue = false,
}: DealCardProps) {
  const locale = useLocale();
  const t = useTranslations("Pipelines.list");
  const tScheduled = useTranslations("ScheduledMessages");
  const scheduledLabel = formatScheduledDate(deal.scheduled_date, locale, deal.scheduled_time);
  const createdAt = new Date(deal.created_at);
  const createdAtLabel = Number.isNaN(createdAt.getTime())
    ? null
    : createdAt.toLocaleDateString(locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
  const details = visibleFields.flatMap((field) => {
    if (field === "company" && deal.contact?.company) return [deal.contact.company];
    if (field === "phone" && deal.contact?.phone) return [deal.contact.phone];
    if (field === "email" && deal.contact?.email) return [deal.contact.email];
    if (field === "assignee" && deal.assignee?.full_name) return [deal.assignee.full_name];
    return [];
  });
  const customDetails = (deal.custom_values ?? [])
    .filter((item) => item.field?.show_on_card && item.value?.trim())
    .map((item) => `${item.field?.field_name}: ${item.value}`);

  const labels = deal.labels ?? [];
  const source = visibleLeadSource(deal.source);

  return (
    <div className="group relative">
    {!isOverlay && onEditLabels && (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Editar card"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-1.5 top-1.5 z-10 flex size-6 items-center justify-center rounded-md bg-card/90 text-muted-foreground opacity-100 shadow-sm ring-1 ring-border transition-opacity hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 data-popup-open:opacity-100"
        >
          <Pencil className="size-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onClick={() => onEdit(deal)} className="cursor-pointer">
            <ExternalLink className="size-4" />
            Abrir card
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onEditLabels(deal)} className="cursor-pointer">
            <Tag className="size-4" />
            Marcadores
          </DropdownMenuItem>
          {deal.needs_attention && onDismissAttention && (
            <DropdownMenuItem onClick={() => onDismissAttention(deal)} className="cursor-pointer">
              <BellOff className="size-4" />
              Retirar aviso de resposta
            </DropdownMenuItem>
          )}
          {onEditSchedule && (
            <DropdownMenuItem onClick={() => onEditSchedule(deal)} className="cursor-pointer">
              <CalendarClock className="size-4" />
              {scheduledLabel ? "Alterar data" : "Inserir data"}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )}
    <button
      type="button"
      onClick={(e) => {
        // `onClick` still fires after a non-drag tap because the PointerSensor
        // requires 5px movement before it counts as a drag.
        if (isOverlay) return;
        e.stopPropagation();
        onEdit(deal);
      }}
      className={`w-full cursor-pointer rounded-2xl border border-[#e8eef5] bg-white px-3.5 py-3 text-left shadow-[0_6px_16px_rgb(15_23_42_/_5%)] transition-colors ${
        deal.needs_attention || scheduledDue || followUpDue ? "deal-awaiting-glow" : ""
      } ${isOverlay ? "shadow-lg" : "hover:border-primary/30"}`}
    >
      {(labels.length > 0 || deal.contact?.has_ad_referral || deal.needs_attention || scheduledDue || followUpDue) && (
        <div className="mb-1.5 flex flex-wrap gap-1 pr-7">
          {deal.needs_attention && (
            <span className="inline-flex h-4 max-w-full items-center text-[11px] font-semibold leading-none text-orange-700 dark:text-orange-300">
              <span className="truncate">{attentionCaption(deal.attention_label, t("awaitingReply"))}</span>
            </span>
          )}
          {(followUpDue || scheduledDue) && !deal.needs_attention && (
            <span className="inline-flex h-4 max-w-full items-center text-[11px] font-semibold leading-none text-primary">
              <span className="truncate">
                {followUpDue
                  ? t("followUpToday")
                  : deal.scheduled_time
                    ? t("scheduledTodayAt", { time: deal.scheduled_time.slice(0, 5) })
                    : t("scheduledToday")}
              </span>
            </span>
          )}
          {deal.contact?.has_ad_referral && <AdSourceBadge />}
          {labels.map((label) => (
            <span
              key={label.id}
              title={label.name || undefined}
              className={`inline-flex h-4 max-w-full items-center rounded-full px-2 text-[10px] font-semibold leading-none text-white ${label.name ? "" : "w-8"}`}
              style={{ backgroundColor: label.color }}
            >
              <span className="truncate">{label.name}</span>
            </span>
          ))}
        </div>
      )}
      <div className={`min-w-0 ${labels.length === 0 ? "pr-7" : ""}`}>
        <div className="flex items-center gap-2">
          <h4 className="min-w-0 truncate text-sm font-semibold leading-snug text-foreground">
            {deal.title}
          </h4>
          {contractLight && <ContractLight state={contractLight} className="mr-2.5" />}
        </div>
        {hasContract && (
          <span className="mt-1 mr-1.5 inline-flex text-indigo-600" role="img" aria-label="Contrato" title="Contrato: abra o lead para ver e copiar os links">
            <FileSignature className="size-4" />
          </span>
        )}
        {hasScheduledMessage && (
          <span className="relative mt-1 inline-flex text-primary" role="img" aria-label={tScheduled("indicator")} title={tScheduled("indicator")}>
            <MessageCircle className="size-4" />
            <Clock className="absolute -bottom-1 -right-1 size-3 rounded-full bg-card" />
          </span>
        )}
      </div>
      {deal.payment_due_date && <PaymentDueBadge dueDate={deal.payment_due_date} className="mt-1 mr-1.5" />}
      {source && (
        <span className="mt-1 inline-flex max-w-full items-center rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-[10px] font-medium text-primary">
          <span className="truncate">{source}</span>
        </span>
      )}
      {details.map((detail, index) => (
        <p key={`${index}-${detail}`} className="mt-1 truncate text-xs text-muted-foreground">
          {detail}
        </p>
      ))}
      {customDetails.map((detail) => (
        <p key={detail} className="mt-1 truncate text-xs text-muted-foreground">
          {detail}
        </p>
      ))}
      {createdAtLabel && (
        <div className="mt-2 flex items-center gap-1.5 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
          <CalendarDays className="size-3.5 shrink-0" />
          <time dateTime={deal.created_at}>{createdAtLabel}</time>
        </div>
      )}
      {(scheduledLabel || deal.last_note) && (
        <div className="mt-1.5 flex min-h-5 items-center gap-2">
          {scheduledLabel && (
            <div
              title="Agendamento"
              className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-1.5 py-0.5 text-[11px] font-semibold text-white"
            >
              <CalendarClock className="size-3.5 shrink-0" />
              <time dateTime={deal.scheduled_date ?? undefined}>{scheduledLabel}</time>
            </div>
          )}
          {deal.last_note && (
            <div className="group/note relative ml-auto inline-flex shrink-0">
              <StickyNote className="size-4 text-yellow-500" aria-label="Nota interna" />
              <div className="pointer-events-none absolute bottom-full right-0 z-50 mb-1 hidden w-56 max-w-[70vw] whitespace-pre-wrap break-words rounded-md border border-border bg-popover p-2 text-xs font-normal text-popover-foreground shadow-lg group-hover/note:block">
                <span className="mb-0.5 block text-[11px] font-semibold text-muted-foreground">Última nota</span>
                <span className="line-clamp-6">{deal.last_note}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </button>
    </div>
  );
}
