export const PIPELINE_STAGE_TYPES = [
  "other",
  "lead",
  "qualified",
  "follow_up",
  "schedule",
  "purchase",
  "disqualified",
] as const;

export type PipelineStageType = (typeof PIPELINE_STAGE_TYPES)[number];
export type MetaStageEventName = "Lead" | "LeadQualified" | "Schedule" | "Purchase" | "LeadDisqualified";

const META_EVENT_BY_STAGE_TYPE: Record<PipelineStageType, MetaStageEventName | null> = {
  other: null,
  lead: "Lead",
  qualified: "LeadQualified",
  follow_up: null,
  schedule: "Schedule",
  purchase: "Purchase",
  disqualified: "LeadDisqualified",
};

export function getMetaEventForStageType(
  stageType: PipelineStageType | null | undefined,
): MetaStageEventName | null {
  return stageType ? META_EVENT_BY_STAGE_TYPE[stageType] ?? null : null;
}
