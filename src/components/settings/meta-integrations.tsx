"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { MetaLogo } from "./brand-logos";
import { PluginScreen } from "./plugin-screen";
import { SettingsBlock } from "./settings-row";
import { getMetaEventForStageType } from "@/lib/pipelines/stage-type";
import type { PipelineStageType } from "@/lib/pipelines/stage-type";
import { AppSelect } from "@/components/ui/app-select";

type SourceType = "elementor" | "meta_instant_form";
type Pipeline = { id: string; name: string };
type Stage = { id: string; name: string; pipeline_id: string; stage_type: PipelineStageType };
type Integration = {
  source_type: SourceType;
  pipeline_id: string;
  dataset_id: string;
  meta_page_id?: string | null;
  api_version: string;
  is_active: boolean;
};
type MetaEvent = {
  id: string;
  event_name: string;
  status: string;
  attempts: number;
  error_message: string | null;
  created_at: string;
};

export function MetaIntegrations({ onBack }: { onBack: () => void }) {
  const [supabase] = useState(() => createClient());
  const { canEditSettings } = useAuth();
  const [sourceType, setSourceType] = useState<SourceType>("elementor");
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [pipelineId, setPipelineId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [pageId, setPageId] = useState("");
  const [pageAccessToken, setPageAccessToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [retryingEventId, setRetryingEventId] = useState<string | null>(null);
  const [events, setEvents] = useState<MetaEvent[]>([]);

  const selectedIntegration = integrations.find((item) => item.source_type === sourceType);
  const pipelineStages = stages.filter((stage) => stage.pipeline_id === pipelineId);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [pipelineResult, integrationResult] = await Promise.all([
        supabase.from("pipelines").select("id, name").order("created_at"),
        fetch("/api/integrations/meta/config", { cache: "no-store" }).then((response) => response.json()),
      ]);
      if (cancelled) return;
      const nextPipelines = (pipelineResult.data ?? []) as Pipeline[];
      const nextIntegrations = (integrationResult.integrations ?? []) as Integration[];
      setPipelines(nextPipelines);
      setIntegrations(nextIntegrations);
      const eventsResult = await fetch(`/api/integrations/meta/events?source_type=${sourceType}`, { cache: "no-store" }).then((response) => response.json());
      setEvents((eventsResult.events ?? []) as MetaEvent[]);
      const current = nextIntegrations.find((item) => item.source_type === sourceType);
      setPipelineId(current?.pipeline_id ?? nextPipelines[0]?.id ?? "");
      setDatasetId(current?.dataset_id ?? "");
      setPageId(current?.meta_page_id ?? "");
      setLoading(false);
    })().catch(() => {
      if (!cancelled) {
        toast.error("Não foi possível carregar a integração Meta.");
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sourceType, supabase]);

  useEffect(() => {
    if (!pipelineId) return;
    supabase
      .from("pipeline_stages")
      .select("id, name, pipeline_id, stage_type")
      .eq("pipeline_id", pipelineId)
      .order("position")
      .then(({ data }) => setStages((data ?? []) as Stage[]));
  }, [pipelineId, supabase]);

  function handleSourceTypeChange(nextSourceType: SourceType) {
    const current = integrations.find((item) => item.source_type === nextSourceType);
    setSourceType(nextSourceType);
    setPipelineId(current?.pipeline_id ?? pipelines[0]?.id ?? "");
    setDatasetId(current?.dataset_id ?? "");
    setPageId(current?.meta_page_id ?? "");
    setAccessToken("");
  }

  async function handleSave() {
    if (!pipelineId || !datasetId || (!selectedIntegration && !accessToken) || (sourceType === "meta_instant_form" && (!pageId || (!selectedIntegration && !pageAccessToken)))) {
      toast.error("Selecione o funil e informe as credenciais.");
      return;
    }
    setSaving(true);
    const response = await fetch("/api/integrations/meta/config", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source_type: sourceType,
        pipeline_id: pipelineId,
        dataset_id: datasetId,
        access_token: accessToken || undefined,
        meta_page_id: sourceType === "meta_instant_form" ? pageId : undefined,
        page_access_token: sourceType === "meta_instant_form" ? pageAccessToken || undefined : undefined,
      }),
    });
    const result = await response.json();
    setSaving(false);
    if (!response.ok) {
      toast.error(result.error ?? "Não foi possível salvar a integração.");
      return;
    }
    setIntegrations((current) => [
      ...current.filter((item) => item.source_type !== sourceType),
      result.integration as Integration,
    ]);
    setAccessToken("");
    toast.success("Integração Meta salva.");
  }

  async function handleTest() {
    setTesting(true);
    const response = await fetch("/api/integrations/meta/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source_type: sourceType }),
    });
    const result = await response.json();
    setTesting(false);
    if (!response.ok) {
      toast.error(result.error ?? "A conexão Meta falhou.");
      return;
    }
    toast.success("Credenciais Meta verificadas. O envio será confirmado no primeiro evento.");
    setIntegrations((current) => current.map((item) => item.source_type === sourceType ? { ...item, is_active: true } : item));
  }

  async function handleRetry(eventId: string) {
    setRetryingEventId(eventId);
    const response = await fetch(`/api/integrations/meta/events/${eventId}/retry`, { method: "POST" });
    const result = await response.json();
    setRetryingEventId(null);
    if (!response.ok || result.status !== "sent") {
      toast.error(result.error ?? "Não foi possível reenviar o evento.");
      return;
    }
    setEvents((current) => current.map((event) => event.id === eventId ? { ...event, status: "sent", error_message: null, attempts: event.attempts + 1 } : event));
    toast.success("Evento reenviado para a Meta.");
  }

  return (
    <PluginScreen
      onBack={onBack}
      logo={<MetaLogo className="size-9" />}
      title="Meta: leads e conversões"
      status={
        loading
          ? undefined
          : !selectedIntegration
            ? "Ainda não conectado"
            : selectedIntegration.is_active
              ? "Conectado"
              : "Precisa de atenção: verifique as credenciais"
      }
    >
      <div className="space-y-10 max-lg:space-y-3">
        <SettingsBlock>
          <Segmented
            aria-label="De onde vêm os leads"
            className="max-w-md"
            value={sourceType}
            onChange={handleSourceTypeChange}
            disabled={loading}
            options={[
              { value: "elementor", label: "Site" },
              { value: "meta_instant_form", label: "Formulário da Meta" },
            ]}
          />

          {loading ? (
            <div className="crm-skeleton mt-6 h-40 rounded-2xl" aria-busy="true" />
          ) : pipelines.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Crie um funil antes de conectar a Meta.</p>
          ) : (
            <form
              className="mt-6 space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSave();
              }}
            >
              <div className="max-w-md space-y-2">
                <Label>Funil que recebe os leads</Label>
                <AppSelect value={pipelineId} onChange={setPipelineId} disabled={!canEditSettings}>
                  {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
                </AppSelect>
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                {sourceType === "meta_instant_form" && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="meta-page">ID da página</Label>
                      <Input id="meta-page" value={pageId} onChange={(event) => setPageId(event.target.value)} disabled={!canEditSettings} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="meta-page-token">Token da página</Label>
                      <Input id="meta-page-token" type="password" autoComplete="off" value={pageAccessToken} onChange={(event) => setPageAccessToken(event.target.value)} disabled={!canEditSettings} placeholder={selectedIntegration ? "Salvo. Preencha só para trocar" : ""} />
                    </div>
                  </>
                )}
                <div className="space-y-2">
                  <Label htmlFor="meta-dataset">ID do conjunto de dados</Label>
                  <Input id="meta-dataset" value={datasetId} onChange={(event) => setDatasetId(event.target.value)} disabled={!canEditSettings} autoComplete="off" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="meta-token">Token de acesso</Label>
                  <Input id="meta-token" type="password" autoComplete="new-password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} disabled={!canEditSettings} placeholder={selectedIntegration ? "Salvo. Preencha só para trocar" : ""} />
                </div>
              </div>
              {canEditSettings ? (
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="lg" disabled={saving}>
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {selectedIntegration ? "Salvar" : "Conectar"}
                  </Button>
                  {selectedIntegration && (
                    <Button type="button" size="lg" variant="outline" onClick={handleTest} disabled={testing}>
                      {testing && <Loader2 className="size-4 animate-spin" />}
                      Verificar
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Só administradores podem mudar esta conexão.</p>
              )}
            </form>
          )}
        </SettingsBlock>

        {pipelines.length > 0 && (
          <SettingsBlock title="O que a Meta recebe" description="Quando o lead entra em cada coluna do funil, este aviso vai para a Meta.">
            <dl className="space-y-2 text-sm">
              {(["lead", "qualified", "schedule", "purchase", "disqualified"] as const).map((stageType) => {
                const names = pipelineStages.filter((stage) => stage.stage_type === stageType).map((stage) => stage.name);
                return (
                  <div key={stageType} className="flex flex-wrap justify-between gap-x-6">
                    <dt className={names.length ? "text-foreground" : "text-muted-foreground"}>
                      {names.length ? names.join(", ") : "Nenhuma coluna"}
                    </dt>
                    <dd className="text-muted-foreground">{getMetaEventForStageType(stageType)}</dd>
                  </div>
                );
              })}
            </dl>
          </SettingsBlock>
        )}

        {events.length > 0 && (
          <SettingsBlock title="Últimos envios">
            <ul className="space-y-1">
              {events.slice(0, 8).map((event) => (
                <li key={event.id} className="flex min-h-11 items-center justify-between gap-4 text-sm">
                  <span className="min-w-0">
                    <span className="block text-foreground">{event.event_name}</span>
                    {event.error_message && <span className="block text-muted-foreground wrap-anywhere">{event.error_message}</span>}
                  </span>
                  {event.status === "failed" ? (
                    <Button variant="outline" onClick={() => handleRetry(event.id)} disabled={retryingEventId === event.id}>
                      {retryingEventId === event.id && <Loader2 className="size-4 animate-spin" />}
                      Tentar de novo
                    </Button>
                  ) : (
                    <span className="shrink-0 text-muted-foreground">{event.status === "sent" ? "Enviado" : "Na fila"}</span>
                  )}
                </li>
              ))}
            </ul>
          </SettingsBlock>
        )}
      </div>
    </PluginScreen>
  );
}
