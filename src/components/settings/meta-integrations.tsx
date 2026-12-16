"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Radio } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsPanelHead } from "./settings-panel-head";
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

export function MetaIntegrations({ onBack }: { onBack?: () => void }) {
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
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title="Integrações Meta"
        description="Conecte o CRM à Meta para enviar eventos de lead, reunião e pagamento confirmado."
      />
      {onBack ? (
        <Button variant="ghost" onClick={onBack} className="mb-3 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground">
          <ArrowLeft className="size-4" />
          Voltar para integrações
        </Button>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Radio className="size-4 text-primary" />
            Origem dos leads
          </CardTitle>
          <CardDescription>Escolha uma origem. Os eventos enviados seguem o tipo padronizado de cada coluna.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-2 sm:max-w-sm">
            <Label>Origem</Label>
            <AppSelect
              value={sourceType}
              onChange={(next) => handleSourceTypeChange(next as SourceType)}
              disabled={loading || !canEditSettings}
              className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground"
            >
              <option value="elementor">Site (Elementor ou webhook)</option>
              <option value="meta_instant_form">Meta Instant Forms</option>
            </AppSelect>
          </div>

          {pipelines.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted p-3 text-sm text-muted-foreground">
              Crie um funil antes de configurar a integração com a Meta.
            </p>
          ) : (
            <>
              <div className="grid gap-2 sm:max-w-lg">
                <Label>Funil</Label>
                <AppSelect value={pipelineId} onChange={(next) => setPipelineId(next)} disabled={!canEditSettings} className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground">
                  {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
                </AppSelect>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 p-3">
                <p className="text-sm font-medium text-foreground">Eventos associados às colunas</p>
                <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                  {(["lead", "qualified", "schedule", "purchase", "disqualified"] as const).map((stageType) => {
                    const eventName = getMetaEventForStageType(stageType);
                    const names = pipelineStages
                      .filter((stage) => stage.stage_type === stageType)
                      .map((stage) => stage.name);
                    return (
                      <p key={stageType}>
                        <span className="font-semibold text-foreground">{eventName}</span>
                        {" · "}
                        {names.length ? names.join(", ") : "Nenhuma coluna configurada"}
                      </p>
                    );
                  })}
                </div>
              </div>
              {sourceType === "meta_instant_form" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2"><Label>ID da Página da Meta</Label><Input value={pageId} onChange={(event) => setPageId(event.target.value)} disabled={!canEditSettings} placeholder="ID da página Meta" /></div>
                  <div className="grid gap-2"><Label>Token de acesso da Página</Label><Input type="password" value={pageAccessToken} onChange={(event) => setPageAccessToken(event.target.value)} disabled={!canEditSettings} placeholder={selectedIntegration ? "Token salvo; informe apenas para substituir" : "Token da página Meta"} /></div>
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground">O nome da coluna pode ser personalizado; o evento é definido pelo tipo selecionado nos três pontos da coluna ou nas configurações do funil.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2"><Label>ID do conjunto de dados</Label><Input value={datasetId} onChange={(event) => setDatasetId(event.target.value)} disabled={!canEditSettings} autoComplete="off" placeholder="ID do conjunto de dados" /></div>
                  <div className="grid gap-2"><Label>Token de acesso</Label><Input type="password" autoComplete="new-password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} disabled={!canEditSettings} placeholder={selectedIntegration ? "Token salvo; informe apenas para substituir" : "Cole o token da Meta"} /></div>
              </div>
              {canEditSettings ? (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={handleSave} disabled={saving || loading}>{saving ? <><Loader2 className="size-4 animate-spin" /> Salvando...</> : "Salvar integração"}</Button>
                  {selectedIntegration ? <Button variant="outline" onClick={handleTest} disabled={testing}>{testing ? <><Loader2 className="size-4 animate-spin" /> Verificando...</> : "Verificar credenciais"}</Button> : null}
                </div>
              ) : <p className="text-xs text-muted-foreground">Somente administradores podem alterar integrações.</p>}
              <div className="border-t border-border pt-4">
                <p className="text-sm font-medium text-foreground">Últimos eventos</p>
                {events.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Nenhum evento enviado ainda.</p> : (
                  <div className="mt-2 space-y-2">
                    {events.slice(0, 8).map((event) => <div key={event.id} className="flex items-center justify-between gap-3 text-xs"><span className="text-foreground">{event.event_name}</span><span className="flex items-center gap-2 text-muted-foreground">{event.status}{event.error_message ? ` — ${event.error_message}` : ""}{event.status === "failed" ? <Button variant="outline" size="sm" onClick={() => handleRetry(event.id)} disabled={retryingEventId === event.id}>{retryingEventId === event.id ? <Loader2 className="size-3 animate-spin" /> : "Tentar de novo"}</Button> : null}</span></div>)}
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
