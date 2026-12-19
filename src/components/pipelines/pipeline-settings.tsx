"use client";

import { useEffect, useState } from "react";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createClient } from "@/lib/supabase/client";
import type { Pipeline, PipelineStage } from "@/types";
import { PIPELINE_STAGE_TYPES, type PipelineStageType } from "@/lib/pipelines/stage-type";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Trash2,
  Plus,
  GripVertical,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { PIPELINE_STAGE_COLORS as STAGE_COLORS } from "@/lib/pipelines/stage-colors";
import {
  generateLeadIntegrationToken,
  hashLeadIntegrationToken,
} from "@/lib/integrations/lead-token";
import { flattenWebhookPayload } from "@/lib/integrations/universal-webhook";
import type { LeadIntegrationMappingTarget } from "@/types";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { LeadFieldsEditor } from "@/components/pipelines/lead-fields-editor";
import type { PipelineCardField } from "@/lib/pipelines/card-fields";
import { AppSelect } from "@/components/ui/app-select";

type UniversalMappingDraft = {
  source_field_id: string;
  source_label: string;
  target_type: LeadIntegrationMappingTarget;
  target_key: string;
  is_required: boolean;
};

const EVENT_STATUS: Record<string, string> = { processed: "Processado", failed: "Falhou", received: "Recebido" };

interface PipelineSettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipeline: Pipeline;
  stages: PipelineStage[];
  onPipelinesChanged: () => void;
  onStagesChanged: () => void;
  visibleCardFields: PipelineCardField[];
  onVisibleCardFieldsChange: (fields: PipelineCardField[]) => void;
}

export function PipelineSettings({
  open,
  onOpenChange,
  pipeline,
  stages,
  onPipelinesChanged,
  onStagesChanged,
  visibleCardFields,
  onVisibleCardFieldsChange,
}: PipelineSettingsProps) {
  const t = useTranslations("Pipelines.settings");
  const tStageType = useTranslations("Pipelines.stageTypes");
  const supabase = createClient();

  const [name, setName] = useState(pipeline.name);
  const [localStages, setLocalStages] = useState<PipelineStage[]>(stages);
  const [newStageName, setNewStageName] = useState("");
  const [newStageColor, setNewStageColor] = useState<string>(STAGE_COLORS[0]);
  const [newStageType, setNewStageType] = useState<PipelineStageType>("other");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [leadIntegration, setLeadIntegration] = useState<{
    id: string;
    is_active: boolean;
    provider: "elementor" | "universal";
    source_label: string | null;
  } | null>(null);
  const [metaIntegration, setMetaIntegration] = useState<{
    id: string;
    is_active: boolean;
    schedule_stage_id: string | null;
    purchase_stage_id: string | null;
  } | null>(null);
  const [updatingIntegration, setUpdatingIntegration] = useState(false);
  const [regeneratedWebhookUrl, setRegeneratedWebhookUrl] = useState<string | null>(null);
  const [integrationEvents, setIntegrationEvents] = useState<Array<{
    id: string;
    status: string;
    external_event_id: string | null;
    error_message: string | null;
    received_at: string;
    payload?: unknown;
  }>>([]);
  const [universalFields, setUniversalFields] = useState<
    Array<{ path: string; value: string }>
  >([]);
  const [universalMappings, setUniversalMappings] = useState<
    UniversalMappingDraft[]
  >([]);
  const [savingMappings, setSavingMappings] = useState(false);

  // Reset form state when the dialog opens or its prop inputs change
  // — legitimate prop-driven sync.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    setName(pipeline.name);
    setLocalStages([...stages].sort((a, b) => a.position - b.position));
    setLeadIntegration(null);
    setMetaIntegration(null);
    setIntegrationEvents([]);
    setUniversalFields([]);
    setUniversalMappings([]);
    if (pipeline.pipeline_type === "integrated") {
      void (async () => {
        const { data } = await supabase
          .from("lead_integrations")
          .select("id, is_active, provider, source_label")
          .eq("pipeline_id", pipeline.id)
          .maybeSingle();
        const integration = (data as unknown as typeof leadIntegration) ?? null;
        setLeadIntegration(integration);
        if (!integration) return;
        const [eventResult, mappingResult] = await Promise.all([
          supabase
            .from("lead_integration_events")
            .select("id, status, external_event_id, error_message, received_at, payload")
            .eq("integration_id", integration.id)
            .order("received_at", { ascending: false })
            .limit(8),
          integration.provider === "universal"
            ? supabase
                .from("lead_integration_mappings")
                .select("source_field_id, source_label, target_type, target_key, is_required")
                .eq("integration_id", integration.id)
            : Promise.resolve({ data: [] }),
        ]);
        const events = (eventResult.data as unknown as typeof integrationEvents) ?? [];
        setIntegrationEvents(events);
        setUniversalMappings(
          (mappingResult.data as unknown as UniversalMappingDraft[]) ?? [],
        );
        const payloadWithFields = events.find((event) => event.payload !== undefined)?.payload;
        setUniversalFields(
          payloadWithFields === undefined
            ? []
            : flattenWebhookPayload(payloadWithFields),
        );
      })();
    }
    void supabase
      .from("meta_integrations")
      .select("id, is_active, schedule_stage_id, purchase_stage_id")
      .eq("pipeline_id", pipeline.id)
      .maybeSingle()
      .then(({ data }) => {
        setMetaIntegration(
          (data as typeof metaIntegration) ?? null,
        );
      });
  }, [open, pipeline, stages, supabase]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  function handleReorder(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = localStages.findIndex((s) => s.id === active.id);
    const newIndex = localStages.findIndex((s) => s.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    if (
      pipeline.pipeline_type === "integrated" &&
      (localStages[oldIndex].name === "Novo Lead" || localStages[newIndex].name === "Novo Lead")
    ) return;
    setLocalStages(arrayMove(localStages, oldIndex, newIndex));
  }

  async function handleSave() {
    setSaving(true);

    // One upsert for all stages — batches N stage writes into a single
    // round-trip. Previous implementation did N sequential UPDATEs which
    // latency-scaled linearly with stage count.
    const stageRows = localStages.map((s, i) => ({
      id: s.id,
      pipeline_id: s.pipeline_id,
      name: s.name,
      color: s.color,
      stage_type: s.stage_type ?? "other",
      position: i,
    }));

    const [renameRes, stagesRes] = await Promise.all([
      supabase
        .from("pipelines")
        .update({ name: name.trim() })
        .eq("id", pipeline.id),
      supabase.from("pipeline_stages").upsert(stageRows, { onConflict: "id" }),
    ]);

    setSaving(false);

    if (renameRes.error || stagesRes.error) {
      toast.error(t("toastFailedSave"));
      return;
    }

    onOpenChange(false);
    onPipelinesChanged();
    onStagesChanged();
    toast.success(t("toastSaved"));
  }

  async function handleAddStage() {
    const trimmed = newStageName.trim();
    if (!trimmed) return;
    const { data, error } = await supabase
      .from("pipeline_stages")
      .insert({
        pipeline_id: pipeline.id,
        name: trimmed,
        color: newStageColor,
        stage_type: newStageType,
        position: localStages.length,
      })
      .select()
      .single();
    if (error || !data) {
      toast.error(t("toastFailedAddStage"));
      return;
    }
    setLocalStages([...localStages, data as PipelineStage]);
    setNewStageName("");
    setNewStageType("other");
    setNewStageColor(STAGE_COLORS[(localStages.length + 1) % STAGE_COLORS.length]);
  }

  async function handleRemoveStage(stageId: string) {
    if (
      pipeline.pipeline_type === "integrated" &&
      localStages.some((stage) => stage.id === stageId && stage.name === "Novo Lead")
    ) {
      toast.error("O estágio Novo Lead é obrigatório neste funil integrado.");
      return;
    }
    if (
      metaIntegration?.is_active &&
      (metaIntegration.schedule_stage_id === stageId ||
        metaIntegration.purchase_stage_id === stageId)
    ) {
      toast.error("Esta coluna está vinculada a um evento da Meta. Desfaça a integração antes de excluí-la.");
      return;
    }
    // Refuse to delete if deals still reference the stage (FK would fail).
    const { count } = await supabase
      .from("deals")
      .select("id", { count: "exact", head: true })
      .eq("stage_id", stageId);
    if (count && count > 0) {
      toast.error(t("toastMoveOrDeleteDeals"));
      return;
    }
    const { error } = await supabase
      .from("pipeline_stages")
      .delete()
      .eq("id", stageId);
    if (error) {
      toast.error(t("toastFailedDeleteStage"));
      return;
    }
    setLocalStages(localStages.filter((s) => s.id !== stageId));
  }

  async function handleDeletePipeline() {
    if (leadIntegration?.is_active || metaIntegration?.is_active) {
      toast.error("Desfaça a integração antes de excluir este funil.");
      return;
    }
    const ok = await confirmAction({
      title: `Excluir o funil ${pipeline.name}?`,
      description: t("deletePipelineDesc"),
      confirmLabel: t("deletePipelineBtn"),
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    // ON DELETE CASCADE handles deals + stages.
    const { error } = await supabase
      .from("pipelines")
      .delete()
      .eq("id", pipeline.id);
    setDeleting(false);
    if (error) {
      toast.error(t("toastFailedDeletePipeline"));
      return;
    }
    onOpenChange(false);
    onPipelinesChanged();
    toast.success(t("toastDeleted"));
  }

  async function handleDeactivateIntegration() {
    if (!leadIntegration) return;
    setUpdatingIntegration(true);
    const { error } = await supabase
      .from("lead_integrations")
      .update({ is_active: false })
      .eq("id", leadIntegration.id);
    setUpdatingIntegration(false);
    if (error) {
      toast.error("Não foi possível desativar o webhook.");
      return;
    }
    setLeadIntegration({ ...leadIntegration, is_active: false });
    toast.success("Webhook desativado");
  }

  async function handleRegenerateWebhook() {
    if (!leadIntegration) return;
    setUpdatingIntegration(true);
    const token = generateLeadIntegrationToken();
    const tokenHash = await hashLeadIntegrationToken(token);
    const { error } = await supabase
      .from("lead_integrations")
      .update({ token_hash: tokenHash, token_prefix: token.slice(0, 11) })
      .eq("id", leadIntegration.id);
    setUpdatingIntegration(false);
    if (error) {
      toast.error("Não foi possível regenerar o webhook.");
      return;
    }
    setRegeneratedWebhookUrl(
      `${window.location.origin}/api/integrations/${leadIntegration.provider === "elementor" ? "elementor" : "webhook"}/${pipeline.id}/${token}`,
    );
    toast.success("Webhook regenerado");
  }

  async function handleSaveUniversalMappings() {
    if (!leadIntegration || leadIntegration.provider !== "universal") return;
    const rows = universalMappings
      .filter((mapping) => mapping.source_field_id.trim())
      .map((mapping) => ({
        integration_id: leadIntegration.id,
        source_field_id: mapping.source_field_id.trim(),
        source_label: mapping.source_label.trim() || mapping.source_field_id.trim(),
        target_type: mapping.target_type,
        target_key: mapping.target_key.trim(),
        is_required: mapping.is_required,
      }));
    if (rows.some((row) => !row.target_key)) {
      toast.error("Informe o destino de todos os campos mapeados.");
      return;
    }
    if (new Set(rows.map((row) => row.source_field_id)).size !== rows.length) {
      toast.error("Cada caminho recebido pode aparecer uma única vez no mapeamento.");
      return;
    }

    setSavingMappings(true);
    const { error: upsertError } = rows.length
      ? await supabase
          .from("lead_integration_mappings")
          .upsert(rows, { onConflict: "integration_id,source_field_id" })
      : { error: null };
    if (upsertError) {
      setSavingMappings(false);
      toast.error("Não foi possível salvar o mapeamento.");
      return;
    }
    const mappedPaths = rows.map((row) => row.source_field_id);
    const { data: savedMappings, error: savedMappingsError } = await supabase
      .from("lead_integration_mappings")
      .select("source_field_id")
      .eq("integration_id", leadIntegration.id);
    if (savedMappingsError) {
      setSavingMappings(false);
      toast.error("O mapeamento foi salvo, mas não foi possível verificar campos antigos.");
      return;
    }
    const stalePaths = (savedMappings ?? [])
      .map((mapping) => mapping.source_field_id as string)
      .filter((path) => !mappedPaths.includes(path));
    if (stalePaths.length) {
      const { error: deleteError } = await supabase
        .from("lead_integration_mappings")
        .delete()
        .eq("integration_id", leadIntegration.id)
        .in("source_field_id", stalePaths);
      if (deleteError) {
        setSavingMappings(false);
        toast.error("O mapeamento foi salvo, mas não foi possível remover os campos antigos.");
        return;
      }
    }

    const { data: pendingEvents, error: pendingEventsError } = await supabase
      .from("lead_integration_events")
      .select("id")
      .eq("integration_id", leadIntegration.id)
      .in("status", ["failed", "received"])
      .is("deal_id", null)
      .order("received_at", { ascending: true })
      .limit(1000);
    if (pendingEventsError) {
      setSavingMappings(false);
      toast.error("Mapeamento salvo, mas não foi possível localizar eventos pendentes.");
      return;
    }
    let failedReprocessing = 0;
    for (const event of pendingEvents ?? []) {
      try {
        const response = await fetch(`/api/integrations/elementor/events/${event.id}/retry`, {
          method: "POST",
        });
        if (!response.ok) {
          failedReprocessing += 1;
          const result = await response.json().catch(() => ({}));
          console.error("Failed to reprocess universal webhook event:", result);
        }
      } catch (error) {
        failedReprocessing += 1;
        console.error("Failed to reprocess universal webhook event:", error);
      }
    }

    const { data: refreshedEvents, error: refreshError } = await supabase
      .from("lead_integration_events")
      .select("id, status, external_event_id, error_message, received_at, payload")
      .eq("integration_id", leadIntegration.id)
      .order("received_at", { ascending: false })
      .limit(8);
    setSavingMappings(false);
    if (refreshError) {
      toast.error("Mapeamento salvo, mas não foi possível atualizar o histórico.");
      return;
    }
    setIntegrationEvents(
      (refreshedEvents as unknown as typeof integrationEvents) ?? [],
    );
    if (failedReprocessing) {
      toast.error(
        `Mapeamento salvo; ${failedReprocessing} evento(s) não puderam ser reprocessados. Confira o histórico.`,
      );
    } else {
      toast.success("Mapeamento salvo e eventos pendentes reprocessados.");
    }
  }

  async function handleRetryEvent(eventId: string) {
    const response = await fetch(`/api/integrations/elementor/events/${eventId}/retry`, {
      method: "POST",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(result?.error || "Não foi possível reprocessar o evento.");
      return;
    }
    setIntegrationEvents((current) =>
      current.map((event) =>
        event.id === eventId
          ? { ...event, status: "processed", error_message: null }
          : event,
      ),
    );
    toast.success("Evento reprocessado");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("managePipeline")}</DialogTitle>
        </DialogHeader>

        <>
            <div className="space-y-7">
              {leadIntegration && (
                <div className="rounded-2xl bg-field p-4">
                  <p className="text-sm font-medium text-foreground">
                    {leadIntegration.provider === "elementor"
                      ? "Integração Elementor"
                      : `Webhook Universal${leadIntegration.source_label ? ` · ${leadIntegration.source_label}` : ""}`}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Webhook: {leadIntegration.is_active ? "ativo" : "desativado"}
                  </p>
                  {leadIntegration.is_active && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleDeactivateIntegration}
                        disabled={updatingIntegration}
                      >
                        {updatingIntegration ? "Desativando..." : "Desativar webhook"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRegenerateWebhook}
                        disabled={updatingIntegration}
                      >
                        Regenerar URL
                      </Button>
                    </div>
                  )}
                  {leadIntegration.provider === "universal" && (
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-muted-foreground">
                        {leadIntegration.source_label || "Webhook Universal"} · campos recebidos
                      </p>
                      {universalFields.length > 0 ? (
                        <div className="max-h-36 space-y-1 overflow-y-auto rounded-2xl bg-popover p-3">
                          {universalFields.map((field) => (
                            <button
                              key={field.path}
                              type="button"
                              className="flex w-full items-center justify-between gap-2 text-left text-xs hover:text-primary"
                              onClick={() =>
                                setUniversalMappings((current) =>
                                  current.some((mapping) => mapping.source_field_id === field.path)
                                    ? current
                                    : [
                                        ...current,
                                        {
                                          source_field_id: field.path,
                                          source_label: field.path,
                                          target_type: "contact",
                                          target_key: "",
                                          is_required: false,
                                        },
                                      ],
                                )
                              }
                            >
                              <code className="truncate">{field.path}</code>
                              <span className="max-w-28 truncate text-muted-foreground">
                                {field.value}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Envie um teste à URL para descobrir os campos. Você também pode informar caminhos manualmente.
                        </p>
                      )}
                      <div className="space-y-2">
                        {universalMappings.map((mapping, index) => (
                          <div
                            key={`${mapping.source_field_id}-${index}`}
                            className="grid gap-2 rounded-2xl bg-popover p-3"
                          >
                            <Input
                              list="universal-webhook-field-paths"
                              value={mapping.source_field_id}
                              onChange={(event) =>
                                setUniversalMappings((current) =>
                                  current.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, source_field_id: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="Caminho recebido (ex.: data.buyer.email)"
                            />
                            <Input
                              value={mapping.source_label}
                              onChange={(event) =>
                                setUniversalMappings((current) =>
                                  current.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, source_label: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="Nome exibido do campo"
                            />
                            <AppSelect
                              value={`${mapping.target_type}:${mapping.target_type === "contact_custom_field" ? "custom" : mapping.target_key}`}
                              onChange={(next) => {
                                const [targetType, targetKey] = next.split(":");
                                setUniversalMappings((current) =>
                                  current.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? {
                                          ...item,
                                          target_type: targetType as LeadIntegrationMappingTarget,
                                          target_key: targetKey === "custom" ? "" : targetKey,
                                        }
                                      : item,
                                  ),
                                );
                              }}
                            >
                              <option value="contact:name">Nome do contato</option>
                              <option value="contact:phone">Telefone</option>
                              <option value="contact:email">E-mail</option>
                              <option value="contact:company">Empresa</option>
                              <option value="deal:notes">Observações do lead</option>
                              <option value="deal:title">Título do lead</option>
                              <option value="contact_custom_field:custom">Campo personalizado do contato</option>
                            </AppSelect>
                            {mapping.target_type === "contact_custom_field" && (
                              <Input
                                value={mapping.target_key}
                                onChange={(event) =>
                                  setUniversalMappings((current) =>
                                    current.map((item, itemIndex) =>
                                      itemIndex === index
                                        ? { ...item, target_key: event.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Nome do campo personalizado"
                              />
                            )}
                            <div className="flex items-center justify-between">
                              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Checkbox
                                  checked={mapping.is_required}
                                  onCheckedChange={(checked) =>
                                    setUniversalMappings((current) =>
                                      current.map((item, itemIndex) =>
                                        itemIndex === index
                                          ? { ...item, is_required: checked === true }
                                          : item,
                                      ),
                                    )
                                  }
                                />
                                Obrigatório
                              </label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setUniversalMappings((current) =>
                                    current.filter((_, itemIndex) => itemIndex !== index),
                                  )
                                }
                              >
                                Remover
                              </Button>
                            </div>
                          </div>
                        ))}
                        <datalist id="universal-webhook-field-paths">
                          {universalFields.map((field) => (
                            <option key={field.path} value={field.path} />
                          ))}
                        </datalist>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setUniversalMappings((current) => [
                              ...current,
                              {
                                source_field_id: "",
                                source_label: "",
                                target_type: "contact",
                                target_key: "",
                                is_required: false,
                              },
                            ])
                          }
                        >
                          <Plus className="size-4" /> Adicionar mapeamento
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleSaveUniversalMappings()}
                          disabled={savingMappings}
                        >
                          {savingMappings ? "Salvando..." : "Salvar e reprocessar"}
                        </Button>
                      </div>
                    </div>
                  )}
                  {integrationEvents.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Últimos recebimentos</p>
                      {integrationEvents.map((event) => (
                        <div key={event.id} className="text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">{EVENT_STATUS[event.status] ?? event.status}</span>
                            <span className="text-muted-foreground">{new Date(event.received_at).toLocaleString('pt-BR')}</span>
                          </div>
                          {event.external_event_id && (
                            <p className="mt-1 truncate text-muted-foreground">ID: {event.external_event_id}</p>
                          )}
                          {event.error_message && (
                            <p className="mt-1 text-destructive">{event.error_message}</p>
                          )}
                          {(event.status === "failed" ||
                            (leadIntegration.provider === "universal" && event.status === "received")) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleRetryEvent(event.id)}
                              className="mt-2"
                            >
                              Reprocessar
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="grid gap-2">
                <Label>{t("pipelineName")}</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="grid gap-2">
                <Label>{t("stages")}</Label>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleReorder}
                >
                  <SortableContext
                    items={localStages.map((s) => s.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="space-y-2">
                      {localStages.map((stage, index) => (
                        <SortableStageRow
                          key={stage.id}
                          stage={stage}
                          onNameChange={(v) => {
                            const updated = [...localStages];
                            updated[index] = { ...updated[index], name: v };
                            setLocalStages(updated);
                          }}
                          onColorChange={(v) => {
                            const updated = [...localStages];
                            updated[index] = { ...updated[index], color: v };
                            setLocalStages(updated);
                          }}
                          onTypeChange={(value) => {
                            const updated = [...localStages];
                            updated[index] = { ...updated[index], stage_type: value };
                            setLocalStages(updated);
                          }}
                          onRemove={() => handleRemoveStage(stage.id)}
                          locked={pipeline.pipeline_type === "integrated" && stage.name === "Novo Lead"}
                          colors={STAGE_COLORS}
                          t={t}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>

                {/* Add new stage */}
                <div className="mt-1 flex flex-wrap gap-1">
                  {STAGE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewStageColor(color)}
                      className="h-5 w-5 rounded-full border-2 transition-transform hover:scale-110"
                      style={{
                        backgroundColor: color,
                        borderColor:
                          newStageColor === color
                            ? "var(--foreground)"
                            : "transparent",
                      }}
                      aria-label={`Escolher a cor ${color}`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    placeholder={t("newStageNamePlaceholder")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddStage();
                    }}
                  />
                  <AppSelect
                    value={newStageType}
                    onChange={(next) => setNewStageType(next as PipelineStageType)}
                    aria-label={tStageType("label")}
                    className="max-w-40"
                  >
                    {PIPELINE_STAGE_TYPES.map((type) => (
                      <option key={type} value={type}>{tStageType(type)}</option>
                    ))}
                  </AppSelect>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleAddStage}
                    disabled={!newStageName.trim()}
                    className="shrink-0"
                  >
                    <Plus className="size-4" />
                    {t("add")}
                  </Button>
                </div>
              </div>

              <LeadFieldsEditor
                pipelineId={pipeline.id}
                visibleCardFields={visibleCardFields}
                onVisibleCardFieldsChange={onVisibleCardFieldsChange}
              />
            </div>

            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() => void handleDeletePipeline()}
                disabled={deleting || leadIntegration?.is_active === true}
                className="text-destructive sm:mr-auto"
              >
                {deleting && <Loader2 className="size-4 animate-spin" />}
                {t("deletePipeline")}
              </Button>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("cancel")}
              </Button>
              <Button onClick={handleSave} disabled={saving || !name.trim()}>
                {saving && <Loader2 className="size-4 animate-spin" />}
                {t("saveChanges")}
              </Button>
            </DialogFooter>
        </>
      </DialogContent>
      <Dialog
        open={regeneratedWebhookUrl !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setRegeneratedWebhookUrl(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo webhook gerado</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            A URL anterior foi invalidada. Copie esta URL agora; ela não será exibida novamente.
          </p>
          <div className="rounded-2xl bg-field p-4">
            <code className="break-all text-xs text-foreground">{regeneratedWebhookUrl}</code>
          </div>
          <DialogFooter>
            <Button
              onClick={() => {
                if (regeneratedWebhookUrl) navigator.clipboard.writeText(regeneratedWebhookUrl);
                toast.success("Webhook copiado");
              }}
            >
              Copiar URL
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

function SortableStageRow({
  stage,
  onNameChange,
  onColorChange,
  onTypeChange,
  onRemove,
  locked,
  colors,
  t,
}: {
  stage: PipelineStage;
  onNameChange: (v: string) => void;
  onColorChange: (v: string) => void;
  onTypeChange: (v: PipelineStageType) => void;
  onRemove: () => void;
  locked: boolean;
  colors: readonly string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: any;
}) {
  const tStageType = useTranslations("Pipelines.stageTypes");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: stage.id, disabled: locked });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="group flex items-center gap-2"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={locked}
        className={`touch-none text-muted-foreground ${locked ? "cursor-not-allowed opacity-40" : "cursor-grab hover:text-foreground active:cursor-grabbing"}`}
        aria-label={t("dragToReorder")}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <ColorSwatch value={stage.color} onChange={onColorChange} colors={colors} t={t} disabled={locked} />
      <Input
        value={stage.name}
        onChange={(e) => onNameChange(e.target.value)}
        disabled={locked}
        className="flex-1"
      />
      <AppSelect
        value={stage.stage_type ?? "other"}
        onChange={(next) => onTypeChange(next as PipelineStageType)}
        disabled={locked}
        aria-label={tStageType("label")}
        className="max-w-40"
      >
        {PIPELINE_STAGE_TYPES.map((type) => (
          <option key={type} value={type}>{tStageType(type)}</option>
        ))}
      </AppSelect>
      <Button
        variant="ghost"
        size="icon"
        onClick={onRemove}
        disabled={locked}
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}

function ColorSwatch({
  value,
  onChange,
  colors,
  disabled,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  colors: readonly string[];
  disabled: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: any;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="h-4 w-4 rounded-full border border-border disabled:cursor-not-allowed disabled:opacity-40"
        style={{ backgroundColor: value }}
        aria-label={t("changeColor")}
      />
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-6 z-20 flex flex-wrap gap-1 rounded-lg border border-border bg-popover p-2 shadow-lg w-36">
            {!disabled && colors.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className="h-5 w-5 rounded-full border-2 transition-transform hover:scale-110"
                style={{
                  backgroundColor: c,
                  borderColor:
                    c === value ? "var(--foreground)" : "transparent",
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
