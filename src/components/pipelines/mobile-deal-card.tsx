"use client";

import {
  ArrowRightLeft,
  BellOff,
  CalendarClock,
  Clock,
  FileSignature,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
  StickyNote,
  Tag,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { Deal } from "@/types";
import type { DealCardProps } from "@/components/pipelines/deal-card";
import { ContractLight } from "@/components/contracts/contract-light";
import { AdSourceBadge } from "@/components/inbox/ad-source-badge";
import { PaymentDueBadge } from "@/components/pipelines/payment-agreement";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { attentionCaption } from "@/lib/automations/lead-silence";
import { formatCurrency } from "@/lib/currency";
import { visibleLeadSource } from "@/lib/integrations/source-display";
import { formatScheduledDate } from "@/lib/schedule-date";
import { cn } from "@/lib/utils";

const circle =
  "flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--m-inner)] text-foreground transition-transform active:scale-95";

/** "agora", "5 min", "3 h", "2 d" and then the date. */
function shortAge(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "agora";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  if (minutes < 1440 * 7) return `${Math.floor(minutes / 1440)} d`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function detailLines(deal: Deal, visibleFields: NonNullable<DealCardProps["visibleFields"]>): string[] {
  const values = {
    company: deal.contact?.company,
    phone: deal.contact?.phone,
    email: deal.contact?.email,
    assignee: deal.assignee?.full_name,
  };
  return [
    ...visibleFields.flatMap((field) => (values[field] ? [values[field] as string] : [])),
    ...(deal.custom_values ?? [])
      .filter((item) => item.field?.show_on_card && item.value?.trim())
      .map((item) => `${item.field?.field_name}: ${item.value}`),
  ];
}

/** Funnel card on the phone: who it is, quick contact and one clear action. */
export function MobileDealCard({
  deal,
  visibleFields = ["company"],
  onEdit,
  onEditLabels,
  onEditSchedule,
  onDismissAttention,
  onChangeStage,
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
  const name = deal.title;
  const phone = deal.contact?.phone?.replace(/\D/g, "");
  const email = deal.contact?.email;
  const source = visibleLeadSource(deal.source);
  const [subtitle, ...details] = detailLines(deal, visibleFields);
  const scheduledLabel = formatScheduledDate(deal.scheduled_date, locale, deal.scheduled_time);
  const labels = deal.labels ?? [];
  const status = deal.needs_attention
    ? attentionCaption(deal.attention_label, t("awaitingReply"))
    : followUpDue
      ? t("followUpToday")
      : scheduledDue
        ? deal.scheduled_time
          ? t("scheduledTodayAt", { time: deal.scheduled_time.slice(0, 5) })
          : t("scheduledToday")
        : null;
  const showSchedule = Boolean(scheduledLabel) && !(scheduledDue && status && !deal.needs_attention && !followUpDue);
  const hasChips =
    labels.length > 0 || deal.contact?.has_ad_referral || hasContract || hasScheduledMessage || deal.payment_due_date || showSchedule;

  return (
    <article className={cn("relative rounded-[28px] bg-[var(--m-tile)] p-4", isOverlay && "shadow-2xl")}>
      {/* The whole card opens the lead; the round buttons sit above this. */}
      <button
        type="button"
        aria-label={`Abrir ${name}`}
        onClick={() => !isOverlay && onEdit(deal)}
        className="absolute inset-0 rounded-[28px]"
      />
      <div className="pointer-events-none relative">
        <div className="flex items-start gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[17px] font-semibold text-primary">
            {name.trim().charAt(0).toUpperCase() || "?"}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex items-center gap-2">
              <h4 className="min-w-0 truncate text-[17px] leading-tight font-semibold text-foreground">{name}</h4>
              {contractLight && <ContractLight state={contractLight} className="mr-2.5 size-2" />}
            </div>
            <p className="mt-1 truncate text-[13px] text-muted-foreground">
              {subtitle || source || deal.contact?.phone || "Sem detalhes"}
            </p>
          </div>
          <div className="flex max-w-[42%] shrink-0 flex-col items-end gap-1.5 pt-0.5">
            {status && (
              <span className="max-w-full truncate rounded-full bg-primary px-2.5 py-1 text-[11px] leading-none font-semibold text-white">
                {status}
              </span>
            )}
            <time dateTime={deal.created_at} className="text-[12px] text-muted-foreground">
              {shortAge(deal.created_at)}
            </time>
          </div>
        </div>

        {details.map((detail, index) => (
          <p key={`${index}-${detail}`} className="mt-1.5 truncate pl-[60px] text-[13px] text-muted-foreground">
            {detail}
          </p>
        ))}
        {subtitle && source && <p className="mt-1 truncate pl-[60px] text-[12px] text-muted-foreground">{source}</p>}

        {hasChips && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {deal.contact?.has_ad_referral && <AdSourceBadge />}
            {labels.map((label) => (
              <span
                key={label.id}
                className={cn(
                  "inline-flex h-6 max-w-full items-center rounded-full px-2.5 text-[11px] font-semibold text-white",
                  !label.name && "w-9",
                )}
                style={{ backgroundColor: label.color }}
              >
                <span className="truncate">{label.name}</span>
              </span>
            ))}
            {showSchedule && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--m-inner)] px-2.5 text-[11px] font-semibold text-foreground">
                <CalendarClock className="size-3.5" /> {scheduledLabel}
              </span>
            )}
            {deal.payment_due_date && <PaymentDueBadge dueDate={deal.payment_due_date} />}
            {hasContract && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--m-inner)] px-2.5 text-[11px] font-semibold text-foreground">
                <FileSignature className="size-3.5" /> Contrato
              </span>
            )}
            {hasScheduledMessage && (
              <span
                role="img"
                aria-label={tScheduled("indicator")}
                className="inline-flex size-6 items-center justify-center rounded-full bg-[var(--m-inner)] text-foreground"
              >
                <Clock className="size-3.5" />
              </span>
            )}
          </div>
        )}
        {deal.last_note && (
          <p className="mt-3 flex items-start gap-1.5 text-[13px] text-muted-foreground">
            <StickyNote className="mt-0.5 size-3.5 shrink-0" aria-label="Última nota" />
            <span className="line-clamp-2">{deal.last_note}</span>
          </p>
        )}

        <div className="mt-3 flex items-center gap-2 [&>*]:pointer-events-auto">
          <p className="!pointer-events-none min-w-0 flex-1 truncate text-[17px] font-semibold tracking-tight text-foreground tabular-nums">
            {deal.value ? (
              formatCurrency(deal.value, deal.currency || "BRL")
            ) : (
              <span className="text-[13px] font-normal text-muted-foreground">Sem valor</span>
            )}
          </p>
          {phone && (
            <a href={`tel:+${phone}`} aria-label={`Ligar para ${name}`} className={circle}>
              <Phone className="size-[18px]" strokeWidth={1.9} />
            </a>
          )}
          {phone && (
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${name}`} className={circle}>
              <MessageCircle className="size-[18px]" strokeWidth={1.9} />
            </a>
          )}
          {!phone && email && (
            <a href={`mailto:${email}`} aria-label={`E-mail para ${name}`} className={circle}>
              <Mail className="size-[18px]" strokeWidth={1.9} />
            </a>
          )}
          {!isOverlay && (onEditLabels || onChangeStage) && (
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`Mais opções de ${name}`} className={circle}>
                <MoreHorizontal className="size-[18px]" strokeWidth={1.9} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 p-1.5">
                {onChangeStage && (
                  <DropdownMenuItem onClick={() => onChangeStage(deal)} className="min-h-11 rounded-xl">
                    <ArrowRightLeft className="size-4" /> Mudar etapa
                  </DropdownMenuItem>
                )}
                {onEditLabels && (
                  <DropdownMenuItem onClick={() => onEditLabels(deal)} className="min-h-11 rounded-xl">
                    <Tag className="size-4" /> Marcadores
                  </DropdownMenuItem>
                )}
                {onEditSchedule && (
                  <DropdownMenuItem onClick={() => onEditSchedule(deal)} className="min-h-11 rounded-xl">
                    <CalendarClock className="size-4" /> {scheduledLabel ? "Alterar data" : "Inserir data"}
                  </DropdownMenuItem>
                )}
                {deal.needs_attention && onDismissAttention && (
                  <DropdownMenuItem onClick={() => onDismissAttention(deal)} className="min-h-11 rounded-xl">
                    <BellOff className="size-4" /> Retirar aviso de resposta
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </article>
  );
}
