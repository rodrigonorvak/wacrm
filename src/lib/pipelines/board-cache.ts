import type { Deal, Pipeline, PipelineStage } from "@/types";

/**
 * In-memory cache of the pipeline board for this browser tab.
 * Opening a lead and coming back renders instantly from here while
 * fresh data loads in the background (stale-while-revalidate).
 */
type BoardEntry = { stages: PipelineStage[]; deals: Deal[] };

let pipelinesCache: { accountId: string; list: Pipeline[] } | null = null;
const boards = new Map<string, BoardEntry>();
const dealsById = new Map<string, Deal>();

let lastPipelineId = "";

/** Before auth resolves accountId is null: trust the tab's cache. */
export function getCachedPipelines(accountId: string | null | undefined): Pipeline[] | null {
  if (!pipelinesCache) return null;
  return !accountId || pipelinesCache.accountId === accountId ? pipelinesCache.list : null;
}

export function getLastPipelineId(): string {
  return lastPipelineId;
}

export function setLastPipelineId(pipelineId: string) {
  lastPipelineId = pipelineId;
}

export function setCachedPipelines(accountId: string | null | undefined, list: Pipeline[]) {
  if (accountId) pipelinesCache = { accountId, list };
}

export function getCachedBoard(pipelineId: string): BoardEntry | null {
  return boards.get(pipelineId) ?? null;
}

export function setCachedBoard(pipelineId: string, entry: BoardEntry) {
  boards.set(pipelineId, entry);
  for (const deal of entry.deals) dealsById.set(deal.id, deal);
}

export function getCachedDeal(dealId: string): Deal | null {
  return dealsById.get(dealId) ?? null;
}
