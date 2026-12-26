"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpenText, CalendarClock, CircleCheck, Plus, Tag, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { createClient } from "@/lib/supabase/client";
import { isPaidStageName } from "@/lib/pipelines/paid-stage";
import type { DealLabel, PipelineStage } from "@/types";
import { DealLabelsDialog } from "@/components/pipelines/deal-labels-dialog";
import { DealScheduleDialog } from "@/components/pipelines/deal-schedule-dialog";
import { ScheduledMessageDialog } from "./scheduled-message-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppSelect } from "@/components/ui/app-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

interface InboxDeal {
  id: string;
  title: string;
  pipeline_id: string;
  stage_id: string;
  value: number;
  scheduled_date: string | null;
  scheduled_time: string | null;
  stage: PipelineStage | null;
  labels: DealLabel[];
}

interface InboxLeadActionsProps {
  /** Scheduled messages only go out through WhatsApp. */
  canSchedule?: boolean;
  contactId: string;
  contactName?: string | null;
  onDealUpdated?: () => void;
  onOpenScripts?: () => void;
  /** Phone: the actions open as a bottom sheet controlled by the thread header. */
  sheet?: { open: boolean; onOpenChange: (open: boolean) => void; children?: ReactNode };
}

/** One row of the phone sheet. */
export const SHEET_ROW =
  "flex min-h-[54px] w-full items-center gap-3.5 rounded-2xl px-3 text-left text-[16px] text-foreground transition-colors active:bg-[var(--m-tile)] disabled:opacity-45 [-webkit-tap-highlight-color:transparent]";

type Action = "labels" | "stage";
type DealRow = Omit<InboxDeal, "labels"> & {
  deal_label_links?: { label: DealLabel | null }[];
};

export function InboxLeadActions({ contactId, contactName, canSchedule = true, onDealUpdated, onOpenScripts, sheet }: InboxLeadActionsProps) {
  const t = useTranslations("Inbox.leadActions");
  const tScheduled = useTranslations("ScheduledMessages");
  const { accountId } = useAuth();
  const canEdit = useCan("send-messages");
  const [deals, setDeals] = useState<InboxDeal[]>([]);
  const [loadingDeals, setLoadingDeals] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [scheduledMessageOpen, setScheduledMessageOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [dealSelectorOpen, setDealSelectorOpen] = useState(false);
  const [selectedDealId, setSelectedDealId] = useState("");
  const [labelsDialogOpen, setLabelsDialogOpen] = useState(false);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [stagesLoading, setStagesLoading] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [savingStage, setSavingStage] = useState(false);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [hasAdReferral, setHasAdReferral] = useState(false);
  const scheduleSaved = useRef(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const supabase = createClient();

    void (async () => {
      try {
        const [{ data, error }, contactResult] = await Promise.all([
          supabase
            .from("deals")
            .select("id, title, pipeline_id, stage_id, value, scheduled_date, scheduled_time, stage:pipeline_stages(*), deal_label_links(label:deal_labels(*))")
            .eq("account_id", accountId)
            .eq("contact_id", contactId)
            .order("created_at", { ascending: false }),
          supabase.from("contacts").select("has_ad_referral").eq("id", contactId).maybeSingle(),
        ]);
        if (!cancelled) setHasAdReferral(Boolean(contactResult.data?.has_ad_referral));
        if (cancelled) return;
        if (error) {
          console.error("[inbox-lead-actions] failed to load contact deals:", error.message);
          toast.error(t("loadDealsError"));
          setDeals([]);
        } else {
          setDeals(((data ?? []) as unknown as DealRow[]).map(({ deal_label_links, ...deal }) => ({
            ...deal,
            labels: (deal_label_links ?? []).flatMap((link) => link.label ? [link.label] : []),
          })));
        }
      } catch (error) {
        if (cancelled) return;
        console.error("[inbox-lead-actions] failed to load contact deals:", error);
        toast.error(t("loadDealsError"));
        setDeals([]);
      } finally {
        if (!cancelled) setLoadingDeals(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, contactId, t]);

  const selectedDeal = deals.find((deal) => deal.id === selectedDealId) ?? null;
  const selectedStage = stages.find((stage) => stage.id === selectedStageId);

  async function beginAction(action: Action, deal: InboxDeal) {
    setSelectedDealId(deal.id);
    setPendingAction(null);
    if (action === "labels") {
      setLabelsDialogOpen(true);
      return;
    }

    setSelectedStageId(deal.stage_id);
    setPaidAmount(String(deal.value ?? ""));
    setStagesLoading(true);
    try {
      const { data, error } = await createClient()
        .from("pipeline_stages")
        .select("*")
        .eq("pipeline_id", deal.pipeline_id)
        .order("position");
      if (error) {
        console.error("[inbox-lead-actions] failed to load pipeline stages:", error.message);
        toast.error(t("loadStagesError"));
        return;
      }
      setStages((data ?? []) as PipelineStage[]);
      setStageDialogOpen(true);
    } catch (error) {
      console.error("[inbox-lead-actions] failed to load pipeline stages:", error);
      toast.error(t("loadStagesError"));
    } finally {
      setStagesLoading(false);
    }
  }

  function chooseAction(action: Action) {
    setExpanded(false);
    sheet?.onOpenChange(false);
    if (!canEdit) return;
    if (deals.length === 0) {
      toast.error(t("noDeals"));
      return;
    }
    if (deals.length === 1) {
      void beginAction(action, deals[0]);
      return;
    }
    setPendingAction(action);
    setSelectedDealId(deals[0].id);
    setDealSelectorOpen(true);
  }

  const requiresAmount = selectedStage?.stage_type === "purchase" || isPaidStageName(selectedStage?.name);

  async function saveStage(scheduledDate?: string, scheduledTime?: string): Promise<boolean> {
    if (!selectedDeal || !selectedStage || savingStage) return false;
    const amount = Number(paidAmount);
    if (requiresAmount && (!Number.isFinite(amount) || !(amount > 0))) {
      toast.error(t("paidAmountRequired"));
      return false;
    }

    if (selectedStage.stage_type === "schedule" && selectedStage.id !== selectedDeal.stage_id && !scheduledDate) {
      scheduleSaved.current = false;
      setStageDialogOpen(false);
      setScheduleDialogOpen(true);
      return false;
    }

    setSavingStage(true);
    try {
      const response = await fetch(`/api/deals/${selectedDeal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stage_id: selectedStageId,
          ...(requiresAmount ? { value: amount, currency: "BRL" } : {}),
          ...(scheduledDate && scheduledTime ? { scheduled_date: scheduledDate, scheduled_time: scheduledTime } : {}),
        }),
      });
      if (!response.ok) {
        console.error("[inbox-lead-actions] failed to update deal stage:", response.status, await response.text());
        toast.error(t("stageUpdateError"));
        return false;
      }

      setDeals((current) => current.map((deal) => deal.id === selectedDeal.id
        ? {
            ...deal,
            stage_id: selectedStageId,
            stage: selectedStage ?? deal.stage,
            ...(requiresAmount ? { value: amount } : {}),
            ...(scheduledDate && scheduledTime ? { scheduled_date: scheduledDate, scheduled_time: scheduledTime } : {}),
          }
        : deal,
      ));
      onDealUpdated?.();
      setStageDialogOpen(false);
      toast.success(t("stageUpdated"));
      return true;
    } catch (error) {
      console.error("[inbox-lead-actions] failed to update deal stage:", error);
      toast.error(t("stageUpdateError"));
      return false;
    } finally {
      setSavingStage(false);
    }
  }

  return (
    <>
      {sheet ? (
        <Sheet open={sheet.open} onOpenChange={sheet.onOpenChange}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            className="max-h-[85dvh] gap-0 overflow-y-auto bg-[var(--m-sheet)] px-3 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))]"
          >
            <span aria-hidden="true" className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-foreground/15" />
            <SheetTitle className="sr-only">Ações da conversa</SheetTitle>
            {onOpenScripts && (
              <button type="button" onClick={() => { sheet.onOpenChange(false); onOpenScripts(); }} className={SHEET_ROW}>
                <BookOpenText className="size-5 text-muted-foreground" /> Script de atendimento
              </button>
            )}
            {canSchedule && (
              <button type="button" onClick={() => { sheet.onOpenChange(false); setScheduledMessageOpen(true); }} className={SHEET_ROW}>
                <CalendarClock className="size-5 text-muted-foreground" /> {tScheduled("title")}
              </button>
            )}
            {!loadingDeals && deals.length > 0 && (
              <>
                <button type="button" onClick={() => chooseAction("stage")} disabled={!canEdit} className={SHEET_ROW}>
                  <CircleCheck className="size-5 text-muted-foreground" /> {t("changeStage")}
                </button>
                <button type="button" onClick={() => chooseAction("labels")} disabled={!canEdit} className={SHEET_ROW}>
                  <Tag className="size-5 text-muted-foreground" /> {t("editLabels")}
                </button>
              </>
            )}
            {sheet.children}
          </SheetContent>
        </Sheet>
      ) : (
      <div className="absolute bottom-3 left-3 z-20 flex flex-col items-start gap-2">
        {expanded && (
          <nav aria-label={t("actionsTitle")} className="flex flex-col items-start gap-2">
            {onOpenScripts && (
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  onOpenScripts();
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-md hover:bg-muted"
              >
                <span>Script</span>
                <BookOpenText className="size-4 text-primary" />
              </button>
            )}
            {canSchedule && (
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  setScheduledMessageOpen(true);
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-md hover:bg-muted"
              >
                <span>{tScheduled("title")}</span>
                <CalendarClock className="size-4 text-blue-600" />
              </button>
            )}
            {!loadingDeals && deals.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => chooseAction("stage")}
                  disabled={!canEdit}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-md hover:bg-muted disabled:opacity-45"
                >
                  <span>{t("changeStage")}</span>
                  <CircleCheck className="size-4 text-emerald-600" />
                </button>
                <button
                  type="button"
                  onClick={() => chooseAction("labels")}
                  disabled={!canEdit}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-md hover:bg-muted disabled:opacity-45"
                >
                  <span>{t("editLabels")}</span>
                  <Tag className="size-4 text-pink-600" />
                </button>
              </>
            )}
          </nav>
        )}
        <button
          type="button"
          aria-label={expanded ? t("closeActions") : t("openActions")}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:bg-primary/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {expanded ? <X className="size-5" /> : <Plus className="size-5" />}
        </button>
      </div>
      )}

      <ScheduledMessageDialog
        contactId={contactId}
        contactName={contactName}
        open={scheduledMessageOpen}
        onOpenChange={setScheduledMessageOpen}
        showTrigger={false}
      />

      <Dialog open={dealSelectorOpen} onOpenChange={setDealSelectorOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("chooseLeadTitle")}</DialogTitle>
            <DialogDescription>{t("chooseLeadDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="inbox-lead-action-deal">{t("lead")}</Label>
            <AppSelect
              id="inbox-lead-action-deal"
              value={selectedDealId}
              onChange={(next) => setSelectedDealId(next)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {deals.map((deal) => (
                <option key={deal.id} value={deal.id}>
                  {deal.title}{deal.stage?.name ? ` — ${deal.stage.name}` : ""}
                </option>
              ))}
            </AppSelect>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDealSelectorOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={!pendingAction || !selectedDeal}
              onClick={() => {
                if (!pendingAction || !selectedDeal) return;
                setDealSelectorOpen(false);
                void beginAction(pendingAction, selectedDeal);
              }}
            >
              {t("continue")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("stageTitle")}</DialogTitle>
            <DialogDescription>{selectedDeal?.title}</DialogDescription>
          </DialogHeader>
          {stagesLoading ? (
            <p className="text-sm text-muted-foreground">{t("loadingStages")}</p>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="inbox-lead-stage">{t("stage")}</Label>
                <AppSelect
                  id="inbox-lead-stage"
                  value={selectedStageId}
                  onChange={(next) => setSelectedStageId(next)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {stages.map((stage) => (
                    <option key={stage.id} value={stage.id}>{stage.name}</option>
                  ))}
                </AppSelect>
              </div>
              {requiresAmount && (
                <div className="grid gap-2">
                  <Label htmlFor="inbox-lead-paid-amount">{t("paidAmount")}</Label>
                  <Input
                    id="inbox-lead-paid-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={paidAmount}
                    onChange={(event) => setPaidAmount(event.target.value)}
                  />
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setStageDialogOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void saveStage()}
              disabled={savingStage || stagesLoading || !selectedStageId}
            >
              {savingStage ? t("savingStage") : t("saveStage")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedDeal && (
        <DealScheduleDialog
          open={scheduleDialogOpen}
          onOpenChange={(open) => {
            setScheduleDialogOpen(open);
            if (!open && !scheduleSaved.current) setStageDialogOpen(true);
          }}
          dealId={selectedDeal.id}
          value={selectedDeal.scheduled_date}
          timeValue={selectedDeal.scheduled_time}
          requireTime
          onSave={async (dealId, date, time) => {
            if (dealId !== selectedDeal.id || !date || !time) {
              toast.error(t("stageUpdateError"));
              return false;
            }
            return saveStage(date, time);
          }}
          onChange={() => { scheduleSaved.current = true; }}
        />
      )}

      {selectedDeal && (
        <DealLabelsDialog
          open={labelsDialogOpen}
          onOpenChange={setLabelsDialogOpen}
          dealId={selectedDeal.id}
          accountId={accountId}
          selected={selectedDeal.labels}
          canEdit={canEdit}
          adReferral={contactId ? { contactId, checked: hasAdReferral } : null}
          onAdReferralChange={setHasAdReferral}
          onChange={(dealId, labels) => {
            setDeals((current) => current.map((deal) => deal.id === dealId ? { ...deal, labels } : deal));
          }}
        />
      )}
    </>
  );
}
