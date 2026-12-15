"use client";

import { Fragment } from "react";
import { CalendarClock, CalendarDays, Check, Mail, Pencil, Phone, Trophy } from "lucide-react";
import type { Deal, PipelineStage } from "@/types";
import { AdSourceBadge } from "@/components/inbox/ad-source-badge";
import { PaymentDueBadge } from "@/components/pipelines/payment-agreement";
import { formatCurrency } from "@/lib/currency";
import { formatScheduledDate } from "@/lib/schedule-date";
import { cn } from "@/lib/utils";

const VISIBLE_STEPS = 4;

/** Four stages around the current one, so names stay readable on a phone. */
export function stageWindow(stages: PipelineStage[], currentId: string) {
  const path = [...stages]
    .sort((a, b) => a.position - b.position)
    .filter((stage) => stage.stage_type !== "disqualified" || stage.id === currentId);
  const current = path.findIndex((stage) => stage.id === currentId);
  const start = Math.max(0, Math.min(current - 1, path.length - VISIBLE_STEPS));
  return { steps: path.slice(start, start + VISIBLE_STEPS), current: current - start };
}

/** Top of the lead screen on the phone: who, how much, where it is, contact. */
export function MobileLeadHero({
  deal,
  name,
  stages,
  canManage,
  onChangeStage,
  onEdit,
  onMarkAsPaid,
}: {
  deal: Deal;
  name: string;
  stages: PipelineStage[];
  canManage: boolean;
  onChangeStage: () => void;
  onEdit: () => void;
  onMarkAsPaid: () => void;
}) {
  const contact = deal.contact;
  const phone = contact?.phone?.replace(/\D/g, "");
  const { steps, current } = stageWindow(stages, deal.stage_id);
  const labels = deal.labels ?? [];
  const scheduled = formatScheduledDate(deal.scheduled_date, "pt-BR", deal.scheduled_time);
  const circle =
    "flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--m-inner)] text-foreground transition-transform active:scale-95";

  return (
    <div className="space-y-4 lg:hidden">
      <div className="flex items-center gap-3 border-b border-border pb-4">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[20px] font-semibold text-primary">
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] leading-tight font-semibold tracking-tight text-foreground">{name}</h2>
          <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
            {contact?.company || deal.assignee?.full_name || deal.source || "Sem responsável"}
          </p>
        </div>
        <span className="max-w-[38%] truncate rounded-full bg-primary px-3 py-1.5 text-[12px] leading-none font-semibold text-white">
          {deal.stage?.name || "Sem etapa"}
        </span>
      </div>

      {(labels.length > 0 || contact?.has_ad_referral) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {contact?.has_ad_referral && <AdSourceBadge />}
          {labels.map((label) => (
            <span
              key={label.id}
              className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold text-white", !label.name && "w-9")}
              style={{ backgroundColor: label.color }}
            >
              {label.name}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onEdit} disabled={!canManage} className="min-w-0 text-left">
          <span className="block truncate text-[32px] leading-tight font-semibold tracking-tight text-foreground tabular-nums">
            {formatCurrency(deal.value ?? 0, deal.currency || "BRL")}
          </span>
          <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            Valor do negócio {canManage && <Pencil className="size-3" />}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2.5 rounded-[20px] bg-[var(--m-tile)] px-3.5 py-2.5">
          {scheduled ? <CalendarClock className="size-[18px] text-primary" /> : <CalendarDays className="size-[18px] text-foreground" />}
          <span>
            <span className="block text-[11px] text-muted-foreground">{scheduled ? "Agendado" : "Criado em"}</span>
            <span className="block text-[13px] font-semibold text-foreground">
              {scheduled || new Date(deal.created_at).toLocaleDateString("pt-BR")}
            </span>
          </span>
        </div>
      </div>

      {deal.payment_due_date && (
        <div className="flex items-center justify-between gap-2 rounded-[20px] bg-[var(--m-tile)] p-3">
          <PaymentDueBadge dueDate={deal.payment_due_date} className="px-3 py-1 text-sm" />
          <button type="button" onClick={onMarkAsPaid} className="h-10 rounded-full bg-[var(--m-inner)] px-4 text-[13px] font-semibold text-foreground">
            Marcar como pago
          </button>
        </div>
      )}

      {steps.length > 1 && (
        <button
          type="button"
          onClick={onChangeStage}
          disabled={!canManage}
          aria-label={`Etapa atual: ${deal.stage?.name ?? "sem etapa"}. Tocar para mudar`}
          className="flex w-full items-start rounded-[24px] bg-[var(--m-tile)] px-2 py-4 text-left"
        >
          {steps.map((stage, index) => {
            const reached = index <= current;
            const Icon = stage.stage_type === "purchase" ? Trophy : Check;
            return (
              <Fragment key={stage.id}>
                {index > 0 && <span aria-hidden="true" className={cn("mt-[17px] -mx-4 h-0.5 flex-1", reached ? "bg-primary" : "bg-foreground/15")} />}
                <span className="flex w-[74px] shrink-0 flex-col items-center gap-2">
                  <span
                    className={cn(
                      "relative flex size-9 items-center justify-center rounded-full",
                      reached ? "bg-primary text-white" : "bg-[var(--m-inner)] text-muted-foreground",
                      index === current && "ring-4 ring-primary/20",
                    )}
                  >
                    {reached || stage.stage_type === "purchase" ? (
                      <Icon className="size-[17px]" strokeWidth={2.4} />
                    ) : (
                      <span className="size-2 rounded-full bg-current opacity-60" />
                    )}
                  </span>
                  <span className={cn("line-clamp-2 w-full text-center text-[11px] leading-tight", index === current ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    {stage.name}
                  </span>
                </span>
              </Fragment>
            );
          })}
        </button>
      )}

      {(phone || contact?.email) && (
        <div className="flex items-center gap-2 rounded-[24px] bg-[var(--m-tile)] p-3 pl-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-foreground">{contact?.phone || contact?.email}</p>
            <p className="truncate text-[13px] text-muted-foreground">
              {contact?.phone && contact?.email ? contact.email : deal.assignee?.full_name ? `Responsável: ${deal.assignee.full_name}` : "Contato do lead"}
            </p>
          </div>
          {phone && (
            <a href={`tel:+${phone}`} aria-label="Ligar" className={circle}>
              <Phone className="size-[19px]" strokeWidth={1.9} />
            </a>
          )}
          {contact?.email && (
            <a href={`mailto:${contact.email}`} aria-label="Enviar e-mail" className={circle}>
              <Mail className="size-[19px]" strokeWidth={1.9} />
            </a>
          )}
        </div>
      )}
      {deal.first_responder?.full_name && (
        <p className="text-[13px] text-muted-foreground">Primeira resposta: {deal.first_responder.full_name}</p>
      )}
    </div>
  );
}
