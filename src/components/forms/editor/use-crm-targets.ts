"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { getMetaEventForStageType, type PipelineStageType } from "@/lib/pipelines/stage-type";

export type CrmPipeline = { id: string; name: string; pipeline_type: string | null };
export type CrmStage = { id: string; name: string; color: string; stage_type: PipelineStageType | null; position: number };

export type CrmTargets = {
  pipelines: CrmPipeline[];
  stages: CrmStage[];
  customFields: string[];
  metaConnected: boolean;
  loading: boolean;
  reload: () => void;
  createPipeline: (name: string) => Promise<{ pipeline: CrmPipeline; stages: CrmStage[] } | null>;
};

/** Same default columns the pipelines page uses for an integrated funnel. */
const INTEGRATED_DEFAULT_STAGES: { name: string; color: string; stage_type: PipelineStageType }[] = [
  { name: "Novo Lead", color: "#3b82f6", stage_type: "lead" },
  { name: "Parou de responder", color: "#f97316", stage_type: "other" },
  { name: "Prospecção iniciada", color: "#eab308", stage_type: "other" },
  { name: "Reunião", color: "#fb923c", stage_type: "schedule" },
  { name: "Contrato a ser assinado", color: "#8b5cf6", stage_type: "other" },
  { name: "Contrato pago", color: "#22c55e", stage_type: "purchase" },
  { name: "Sem interesse", color: "#94a3b8", stage_type: "disqualified" },
];

export function stageEventLabel(stage: CrmStage | undefined): string | null {
  return getMetaEventForStageType(stage?.stage_type ?? null);
}

export function useCrmTargets(pipelineId: string | null): CrmTargets {
  const { accountId } = useAuth();
  const [pipelines, setPipelines] = useState<CrmPipeline[]>([]);
  const [pipelineInfo, setPipelineInfo] = useState<{ id: string; stages: CrmStage[]; meta: boolean } | null>(null);
  const [customFields, setCustomFields] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    Promise.all([
      supabase.from("pipelines").select("id, name, pipeline_type").eq("account_id", accountId).order("created_at"),
      supabase.from("custom_fields").select("field_name").eq("account_id", accountId).order("field_name"),
    ]).then(([pipelinesResult, fieldsResult]) => {
      setPipelines((pipelinesResult.data ?? []) as CrmPipeline[]);
      setCustomFields(
        ((fieldsResult.data ?? []) as { field_name: string }[])
          .map((row) => row.field_name)
          .filter((name) => !name.startsWith("meta_") && !name.startsWith("utm_")),
      );
      setLoading(false);
    });
  }, [accountId, version]);

  useEffect(() => {
    if (!pipelineId) return;
    const supabase = createClient();
    Promise.all([
      supabase
        .from("pipeline_stages")
        .select("id, name, color, stage_type, position")
        .eq("pipeline_id", pipelineId)
        .order("position"),
      supabase.from("meta_integrations").select("id").eq("pipeline_id", pipelineId).eq("is_active", true).limit(1),
    ]).then(([stagesResult, metaResult]) => {
      setPipelineInfo({
        id: pipelineId,
        stages: (stagesResult.data ?? []) as CrmStage[],
        meta: (metaResult.data ?? []).length > 0,
      });
    });
  }, [pipelineId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const createPipeline = useCallback(
    async (name: string) => {
      if (!accountId) return null;
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return null;
      const { data: pipeline, error } = await supabase
        .from("pipelines")
        .insert({ user_id: session.user.id, account_id: accountId, name, pipeline_type: "integrated" })
        .select("id, name, pipeline_type")
        .single();
      if (error || !pipeline) return null;
      const { data: created } = await supabase
        .from("pipeline_stages")
        .insert(INTEGRATED_DEFAULT_STAGES.map((stage, position) => ({ ...stage, position, pipeline_id: pipeline.id })))
        .select("id, name, color, stage_type, position");
      await fetch("/api/automations/lead-silence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pipeline_id: pipeline.id }),
      }).catch(() => undefined);
      const result = {
        pipeline: pipeline as CrmPipeline,
        stages: ((created ?? []) as CrmStage[]).sort((a, b) => a.position - b.position),
      };
      setPipelines((current) => [...current, result.pipeline]);
      return result;
    },
    [accountId],
  );

  const current = pipelineId && pipelineInfo?.id === pipelineId ? pipelineInfo : null;
  return {
    pipelines,
    stages: current?.stages ?? [],
    customFields,
    metaConnected: current?.meta ?? false,
    loading,
    reload,
    createPipeline,
  };
}
