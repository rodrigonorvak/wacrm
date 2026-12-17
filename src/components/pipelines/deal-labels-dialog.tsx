"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronLeft, Loader2, Pencil, Plus, Search, Target, Zap } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DealLabel } from "@/types";

// Solid colors that keep white text readable on the card.
export const DEAL_LABEL_COLORS = [
  "#16a34a",
  "#0d9488",
  "#0891b2",
  "#2563eb",
  "#7c3aed",
  "#e10073",
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#475569",
];

const INITIAL_VISIBLE = 5;

const WEBHOOK_EVENT_SUGGESTIONS = [
  "myeduzz.invoice_opened",
  "myeduzz.invoice_paid",
  "myeduzz.contract_pix_attempted",
  "myeduzz.contract_card_attempted",
  "myeduzz.contract_bankslip_attempted",
  "sun.cart_abandonment",
  "nutror.enrollment_created",
];

interface DealLabelsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dealId: string;
  accountId: string | null;
  selected: DealLabel[];
  canEdit?: boolean;
  onChange: (dealId: string, labels: DealLabel[]) => void;
  /** Present when this lead was marked as coming from an ad. */
  adReferral?: { contactId: string; checked: boolean } | null;
  onAdReferralChange?: (checked: boolean) => void;
}

type EditorState = {
  id: string | null;
  name: string;
  color: string;
  webhookEvent: string;
  conditionPath: string;
  conditionValue: string;
  moveStageId: string;
  /** Automation section open even before an event name is typed. */
  automation?: boolean;
} | null;

type StageOption = { id: string; name: string; pipelineName: string; color: string | null };

export function DealLabelsDialog({
  open,
  onOpenChange,
  dealId,
  accountId,
  selected,
  canEdit = true,
  onChange,
  adReferral = null,
  onAdReferralChange,
}: DealLabelsDialogProps) {
  const tAd = useTranslations("AdSource");
  const supabase = useMemo(() => createClient(), []);
  const [adChecked, setAdChecked] = useState(false);
  const [adVisible, setAdVisible] = useState(false);
  const [labels, setLabels] = useState<DealLabel[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [editor, setEditor] = useState<EditorState>(null);
  const [busy, setBusy] = useState(false);

  const loadLabels = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("deal_labels")
      .select("*")
      .eq("account_id", accountId)
      .order("created_at");
    if (error) toast.error("Não foi possível carregar os marcadores");
    setLabels((data ?? []) as DealLabel[]);
    const { data: stageRows } = await supabase
      .from("pipeline_stages")
      .select("id, name, color, position, pipelines(name)")
      .order("position");
    setStages(
      ((stageRows ?? []) as unknown as {
        id: string;
        name: string;
        color: string | null;
        pipelines: { name: string } | { name: string }[] | null;
      }[]).map((row) => ({
        id: row.id,
        name: row.name,
        color: row.color,
        pipelineName: (Array.isArray(row.pipelines) ? row.pipelines[0]?.name : row.pipelines?.name) ?? "",
      }))
    );
    setLoading(false);
  }, [supabase, accountId]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuery("");
    setShowAll(false);
    setEditor(null);
    setAdChecked(Boolean(adReferral?.checked));
    setAdVisible(Boolean(adReferral?.contactId));
    void loadLabels();
    // Snapshot the ad flag when the dialog opens. Updating it afterwards
    // must not hide the row mid-click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loadLabels]);

  const selectedIds = new Set(selected.map((label) => label.id));
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = labels.filter((label) => label.name.toLowerCase().includes(normalizedQuery));
  const visible = showAll || normalizedQuery ? filtered : filtered.slice(0, INITIAL_VISIBLE);

  async function toggle(label: DealLabel) {
    if (!accountId || !canEdit || busy) return;
    setBusy(true);
    const isSelected = selectedIds.has(label.id);
    const { error } = isSelected
      ? await supabase.from("deal_label_links").delete().eq("deal_id", dealId).eq("label_id", label.id)
      : await supabase
          .from("deal_label_links")
          .insert({ deal_id: dealId, label_id: label.id, account_id: accountId });
    setBusy(false);
    if (error) {
      toast.error("Não foi possível atualizar o marcador");
      return;
    }
    onChange(dealId, isSelected ? selected.filter((item) => item.id !== label.id) : [...selected, label]);
  }

  async function toggleAdReferral() {
    if (!adReferral?.contactId || !canEdit || busy) return;
    const next = !adChecked;
    setBusy(true);
    const { data, error } = await supabase
      .from("contacts")
      .update({ has_ad_referral: next })
      .eq("id", adReferral.contactId)
      .select("id")
      .maybeSingle();
    setBusy(false);
    if (error || !data) {
      toast.error("Não foi possível atualizar o marcador");
      return;
    }
    setAdChecked(next);
    onAdReferralChange?.(next);
  }

  async function saveEditor() {
    if (!editor || !accountId || busy) return;
    setBusy(true);
    const name = editor.name.trim();
    const webhookEvent = editor.webhookEvent.trim() || null;
    const conditionPath = webhookEvent ? editor.conditionPath.trim() || null : null;
    const conditionValue = conditionPath ? editor.conditionValue.trim() || null : null;
    if (!name) {
      setBusy(false);
      toast.error("Informe o título do marcador");
      return;
    }
    if (conditionPath && !conditionValue) {
      setBusy(false);
      toast.error("Informe o valor da condição");
      return;
    }
    const sameRule = (item: DealLabel) =>
      item.webhook_event === webhookEvent &&
      (item.webhook_condition_path ?? null) === conditionPath &&
      (item.webhook_condition_value ?? null) === conditionValue;
    const duplicateEvent = webhookEvent
      ? labels.find((item) => sameRule(item) && item.id !== editor.id)
      : null;
    if (duplicateEvent) {
      setBusy(false);
      toast.error(`Essa regra já está vinculada ao marcador "${duplicateEvent.name}"`);
      return;
    }
    const rule = {
      webhook_event: webhookEvent,
      webhook_condition_path: conditionPath,
      webhook_condition_value: conditionValue,
      webhook_move_stage_id: webhookEvent ? editor.moveStageId || null : null,
    };
    if (editor.id) {
      const { data, error } = await supabase
        .from("deal_labels")
        .update({ name, color: editor.color, ...rule })
        .eq("id", editor.id)
        .select()
        .single();
      setBusy(false);
      if (error || !data) {
        toast.error("Não foi possível salvar o marcador");
        return;
      }
      const updated = data as DealLabel;
      setLabels((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      if (selectedIds.has(updated.id)) {
        onChange(dealId, selected.map((item) => (item.id === updated.id ? updated : item)));
      }
    } else {
      const { data, error } = await supabase
        .from("deal_labels")
        .insert({ account_id: accountId, name, color: editor.color, ...rule })
        .select()
        .single();
      setBusy(false);
      if (error || !data) {
        toast.error("Não foi possível criar o marcador");
        return;
      }
      setLabels((current) => [...current, data as DealLabel]);
    }
    setEditor(null);
  }

  async function deleteEditorLabel() {
    if (!editor?.id || busy) return;
    setBusy(true);
    const { error } = await supabase.from("deal_labels").delete().eq("id", editor.id);
    setBusy(false);
    if (error) {
      toast.error("Não foi possível excluir o marcador");
      return;
    }
    const removedId = editor.id;
    setLabels((current) => current.filter((item) => item.id !== removedId));
    if (selectedIds.has(removedId)) onChange(dealId, selected.filter((item) => item.id !== removedId));
    setEditor(null);
  }

  const automationOn = Boolean(editor && (editor.webhookEvent.trim() || editor.automation));
  const moveStage = editor ? stages.find((stage) => stage.id === editor.moveStageId) : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:p-0">
        <DialogHeader className="flex-row items-center gap-1 px-6 pt-6 pb-3 text-left">
          {editor && (
            <button
              type="button"
              aria-label="Voltar para os marcadores"
              onClick={() => setEditor(null)}
              className="-ml-2 flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
          )}
          <div className="min-w-0">
            <DialogTitle>
              {editor ? (editor.id ? "Editar marcador" : "Novo marcador") : "Marcadores"}
            </DialogTitle>
          </div>
        </DialogHeader>

        {editor ? (
          <div className="crm-page-enter flex min-h-0 flex-1 flex-col">
            <div className="space-y-6 overflow-y-auto px-6 py-3">
              <div className="flex h-20 items-center justify-center rounded-2xl bg-field px-4">
                <span
                  className="inline-flex h-7 max-w-full items-center rounded-full px-3 text-sm font-semibold text-white transition-colors"
                  style={{ backgroundColor: editor.color }}
                >
                  <span className="truncate">{editor.name.trim() || "Nome do marcador"}</span>
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="deal-label-name" className="text-sm font-medium text-foreground">Nome</label>
                  <span className="text-xs text-muted-foreground tabular-nums">{editor.name.length}/40</span>
                </div>
                <Input
                  id="deal-label-name"
                  autoFocus
                  value={editor.name}
                  maxLength={40}
                  placeholder="Ex.: Quente, Pagou, Retornar"
                  onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void saveEditor();
                  }}
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Cor</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor do marcador">
                  {DEAL_LABEL_COLORS.map((color) => {
                    const selected = editor.color.toLowerCase() === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={`Cor ${color}`}
                        onClick={() => setEditor({ ...editor, color })}
                        className={`flex size-7 items-center justify-center rounded-full text-white transition-transform hover:scale-110 ${selected ? "ring-2 ring-offset-2 ring-offset-background" : ""}`}
                        style={{ backgroundColor: color, ...(selected ? { ["--tw-ring-color" as string]: color } : {}) }}
                      >
                        {selected && <Check className="size-3.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">Aplicar automaticamente</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      Quando um evento chegar pela integração (ex.: pagamento aprovado), o card recebe este marcador.
                    </p>
                  </div>
                  <Switch
                    checked={automationOn}
                    aria-label="Aplicar automaticamente"
                    onCheckedChange={(checked) =>
                      setEditor({
                        ...editor,
                        automation: checked,
                        ...(checked ? {} : { webhookEvent: "", conditionPath: "", conditionValue: "", moveStageId: "" }),
                      })
                    }
                  />
                </div>
                {automationOn && (
                  <div className="crm-page-enter space-y-4 pt-4">
                    <div className="space-y-2">
                      <label htmlFor="deal-label-webhook-event" className="text-sm font-medium text-foreground">
                        Nome do evento
                      </label>
                      <Input
                        id="deal-label-webhook-event"
                        list="deal-label-webhook-events"
                        value={editor.webhookEvent}
                        maxLength={120}
                        placeholder="Ex.: pagamento_aprovado"
                        onChange={(event) => setEditor({ ...editor, webhookEvent: event.target.value })}
                      />
                      <datalist id="deal-label-webhook-events">
                        {WEBHOOK_EVENT_SUGGESTIONS.map((event) => (
                          <option key={event} value={event} />
                        ))}
                      </datalist>
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-foreground">
                        Só quando <span className="font-normal text-muted-foreground">(opcional)</span>
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          value={editor.conditionPath}
                          maxLength={120}
                          placeholder="Campo"
                          aria-label="Campo do evento"
                          onChange={(event) => setEditor({ ...editor, conditionPath: event.target.value })}
                        />
                        <Input
                          value={editor.conditionValue}
                          maxLength={120}
                          placeholder="for igual a"
                          aria-label="Valor esperado"
                          disabled={!editor.conditionPath.trim()}
                          onChange={(event) => setEditor({ ...editor, conditionValue: event.target.value })}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-foreground">E mover o card para</p>
                      <DropdownMenu>
                        <DropdownMenuTrigger className="flex h-11 w-full items-center gap-2 rounded-2xl bg-field px-4 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
                          {moveStage ? (
                            <>
                              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: moveStage.color || "#94a3b8" }} />
                              <span className="min-w-0 flex-1 truncate">
                                {moveStage.pipelineName ? `${moveStage.pipelineName} › ` : ""}
                                {moveStage.name}
                              </span>
                            </>
                          ) : (
                            <span className="flex-1 text-muted-foreground">Não mover</span>
                          )}
                          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="max-h-72 w-(--anchor-width) overflow-y-auto">
                          <DropdownMenuItem onClick={() => setEditor({ ...editor, moveStageId: "" })} className="cursor-pointer gap-2">
                            <span className="flex-1">Não mover</span>
                            {!editor.moveStageId && <Check className="size-4 text-primary" />}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {stages.map((stage) => (
                            <DropdownMenuItem
                              key={stage.id}
                              onClick={() => setEditor({ ...editor, moveStageId: stage.id })}
                              className="cursor-pointer gap-2"
                            >
                              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: stage.color || "#94a3b8" }} />
                              <span className="min-w-0 flex-1 truncate">
                                {stage.pipelineName ? <span className="text-muted-foreground">{stage.pipelineName} › </span> : null}
                                {stage.name}
                              </span>
                              {editor.moveStageId === stage.id && <Check className="size-4 text-primary" />}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Ao receber o evento, o card fica só com este marcador (os de outros eventos saem).
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 px-6 pt-3 pb-6">
              {editor.id && (
                <Button
                  type="button"
                  size="lg"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void deleteEditorLabel()}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  Excluir
                </Button>
              )}
              <div className="ml-auto flex gap-2">
                <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => setEditor(null)}>
                  Cancelar
                </Button>
                <Button type="button" size="lg" disabled={busy || !editor.name.trim()} onClick={() => void saveEditor()}>
                  {busy && <Loader2 className="size-4 animate-spin" />}
                  {editor.id ? "Salvar" : "Criar marcador"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="crm-page-enter flex min-h-0 flex-1 flex-col">
            <div className="px-6 pb-2">
              <label className="relative block">
                <span className="sr-only">Buscar marcadores</span>
                <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar marcadores"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-11"
                />
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">
              {adVisible && tAd("advertisement").toLowerCase().includes(normalizedQuery) && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={adChecked}
                  disabled={!canEdit || busy}
                  onClick={() => void toggleAdReferral()}
                  className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-field disabled:opacity-60"
                >
                  <span className={`flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-colors ${adChecked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"}`}>
                    {adChecked && <Check className="size-3" />}
                  </span>
                  <span className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full bg-slate-600 px-2.5 text-xs font-semibold text-white">
                    <Target className="size-3 shrink-0" />
                    <span className="truncate">{tAd("advertisement")}</span>
                  </span>
                </button>
              )}
              {loading ? (
                <div className="space-y-1 px-2 py-1">
                  {[0, 1, 2].map((i) => <div key={i} className="crm-skeleton h-8 rounded-lg" />)}
                </div>
              ) : visible.length === 0 ? (
                <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
                  <p className="text-sm font-medium text-foreground">
                    {labels.length === 0 ? "Nenhum marcador ainda" : "Nada encontrado"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {labels.length === 0 ? "Crie um para separar seus leads, como Quente ou Retornar." : "Tente outro nome."}
                  </p>
                </div>
              ) : (
                visible.map((label) => {
                  const checked = selectedIds.has(label.id);
                  return (
                    <div key={label.id} className="group flex items-center gap-1 rounded-2xl transition-colors hover:bg-field">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        disabled={!canEdit}
                        onClick={() => void toggle(label)}
                        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 disabled:opacity-60"
                      >
                        <span className={`flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-[1.5px] transition-colors ${checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"}`}>
                          {checked && <Check className="size-3" />}
                        </span>
                        <span
                          className="inline-flex h-6 min-w-0 items-center rounded-full px-2.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: label.color }}
                        >
                          <span className="truncate">{label.name}</span>
                        </span>
                        {label.webhook_event && (
                          <span title={`Automática: ${label.webhook_event}`} className="text-muted-foreground">
                            <Zap className="size-3.5" />
                          </span>
                        )}
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`Editar marcador ${label.name}`}
                          onClick={() => setEditor({ id: label.id, name: label.name, color: label.color, webhookEvent: label.webhook_event ?? "", conditionPath: label.webhook_condition_path ?? "", conditionValue: label.webhook_condition_value ?? "", moveStageId: label.webhook_move_stage_id ?? "", automation: Boolean(label.webhook_event) })}
                          className="mr-1 flex size-9 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 max-sm:opacity-100"
                        >
                          <Pencil className="size-4" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              {!showAll && !normalizedQuery && filtered.length > INITIAL_VISIBLE && (
                <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-lg px-2 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-field hover:text-foreground">
                  Mostrar todos ({filtered.length})
                </button>
              )}
            </div>
            {canEdit && (
              <div className="px-6 pt-2 pb-6">
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  onClick={() => setEditor({ id: null, name: "", color: DEAL_LABEL_COLORS[5], webhookEvent: "", conditionPath: "", conditionValue: "", moveStageId: "", automation: false })}
                >
                  <Plus className="size-4" /> Novo marcador
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
