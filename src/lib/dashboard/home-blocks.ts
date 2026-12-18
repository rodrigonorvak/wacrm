import type { SupabaseClient, User } from "@supabase/supabase-js";
import { daysAgoStart, localDayKey, startOfLocalDay } from "@/lib/dashboard/date-utils";
import type { MetricsBundle } from "@/lib/dashboard/types";
import { isPaidStageName } from "@/lib/pipelines/paid-stage";
import type { PipelineStageType } from "@/lib/pipelines/stage-type";

/** A block on the phone home. "stage:<id>" shows how many leads sit in that stage. */
export type HomeBlockId = string;

export interface HomeBlockValue {
  value: number;
  /** Difference to yesterday, when that comparison makes sense. */
  delta?: number;
}

export interface HomeStage {
  id: string;
  name: string;
  color: string | null;
  position: number;
  stage_type?: PipelineStageType | null;
  pipeline_id: string;
  pipeline: { name: string } | null;
}

export interface ContractSummary {
  sent: number;
  awaiting_form: number;
  awaiting_signatures: number;
  completed: number;
}

interface LoadContext {
  db: SupabaseClient;
  stages: HomeStage[];
  contracts: () => Promise<ContractSummary>;
}

export interface HomeBlockDefinition {
  id: HomeBlockId;
  label: string;
  group: "Leads" | "Vendas" | "Contratos" | "Conversas" | "Painéis grandes";
  size: "small" | "wide";
  href: string;
  money?: boolean;
  /** Contracts exist only for the platform's master user. */
  masterOnly?: boolean;
  fromMetrics?: (metrics: MetricsBundle) => HomeBlockValue;
  load?: (context: LoadContext) => Promise<HomeBlockValue>;
}

const FUNNEL = "/pipelines?date=max";

const monthStart = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
};

const dayKeyIn = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDayKey(date);
};

type CountQuery = PromiseLike<{ count: number | null; error: { message: string } | null }>;

async function count(query: CountQuery): Promise<number> {
  const { count: total, error } = await query;
  if (error) throw new Error(error.message);
  return total ?? 0;
}

const isPurchase = (stage: HomeStage) => stage.stage_type === "purchase" || isPaidStageName(stage.name);
const isMql = (stage: HomeStage) => stage.stage_type === "qualified" || /\bmql\b/i.test(stage.name);

interface StageEntry {
  deal_id: string;
  deal: { value: number | null; stage_id: string } | null;
}

/** Leads that entered one of these stages in the period, each counted once. */
async function enteredStages(db: SupabaseClient, stageIds: string[], from: Date, to?: Date): Promise<StageEntry[]> {
  if (stageIds.length === 0) return [];
  let query = db
    .from("deal_stage_history")
    .select("deal_id, deal:deals(value, stage_id)")
    .in("to_stage_id", stageIds)
    .gte("changed_at", from.toISOString());
  if (to) query = query.lt("changed_at", to.toISOString());
  const { data, error } = await query.limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as StageEntry[];
  return [...new Map(rows.map((row) => [row.deal_id, row])).values()];
}

/** Sales of the month: entered a paid stage and are still in one. */
async function monthSales({ db, stages }: LoadContext): Promise<StageEntry[]> {
  const ids = stages.filter(isPurchase).map((stage) => stage.id);
  const rows = await enteredStages(db, ids, monthStart());
  return rows.filter((row) => row.deal && ids.includes(row.deal.stage_id));
}

const countDeals = (db: SupabaseClient) => db.from("deals").select("id", { count: "exact", head: true });
const versus = (pair: { current: number; previous: number }): HomeBlockValue => ({
  value: pair.current,
  delta: pair.current - pair.previous,
});

export const HOME_BLOCKS: HomeBlockDefinition[] = [
  { id: "contacts_today", label: "Contatos novos hoje", group: "Leads", size: "small", href: "/contacts", fromMetrics: (m) => versus(m.newContactsToday) },
  {
    id: "leads_month",
    label: "Leads novos no mês",
    group: "Leads",
    size: "small",
    href: FUNNEL,
    load: async ({ db }) => ({ value: await count(countDeals(db).gte("created_at", monthStart().toISOString())) }),
  },
  {
    id: "mql_today",
    label: "Leads MQL hoje",
    group: "Leads",
    size: "small",
    href: FUNNEL,
    load: async ({ db, stages }) => {
      const ids = stages.filter(isMql).map((stage) => stage.id);
      const [today, yesterday] = await Promise.all([
        enteredStages(db, ids, startOfLocalDay()),
        enteredStages(db, ids, daysAgoStart(1), startOfLocalDay()),
      ]);
      return { value: today.length, delta: today.length - yesterday.length };
    },
  },
  {
    id: "mql_month",
    label: "Leads MQL no mês",
    group: "Leads",
    size: "small",
    href: FUNNEL,
    load: async ({ db, stages }) => ({
      value: (await enteredStages(db, stages.filter(isMql).map((stage) => stage.id), monthStart())).length,
    }),
  },
  { id: "ad_leads_today", label: "Leads de anúncio hoje", group: "Leads", size: "small", href: FUNNEL, fromMetrics: (m) => versus(m.adLeadsToday) },
  { id: "organic_leads_today", label: "Leads orgânicos hoje", group: "Leads", size: "small", href: FUNNEL, fromMetrics: (m) => versus(m.organicLeadsToday) },
  {
    id: "awaiting_reply",
    label: "Aguardando resposta",
    group: "Leads",
    size: "small",
    href: FUNNEL,
    load: async ({ db }) => ({ value: await count(countDeals(db).eq("needs_attention", true)) }),
  },
  {
    id: "disqualified_month",
    label: "Sem interesse no mês",
    group: "Leads",
    size: "small",
    href: FUNNEL,
    load: async ({ db, stages }) => ({
      value: (
        await enteredStages(db, stages.filter((stage) => stage.stage_type === "disqualified").map((stage) => stage.id), monthStart())
      ).length,
    }),
  },
  {
    id: "meetings_today",
    label: "Agendados para hoje",
    group: "Vendas",
    size: "small",
    href: "/calendar",
    load: async ({ db }) => ({ value: await count(countDeals(db).eq("scheduled_date", dayKeyIn(0))) }),
  },
  {
    id: "meetings_week",
    label: "Agendados em 7 dias",
    group: "Vendas",
    size: "small",
    href: "/calendar",
    load: async ({ db }) => ({
      value: await count(countDeals(db).gte("scheduled_date", dayKeyIn(0)).lt("scheduled_date", dayKeyIn(7))),
    }),
  },
  {
    id: "sales_month",
    label: "Vendas no mês",
    group: "Vendas",
    size: "small",
    href: FUNNEL,
    load: async (context) => ({ value: (await monthSales(context)).length }),
  },
  {
    id: "sales_value_month",
    label: "Valor vendido no mês",
    group: "Vendas",
    size: "small",
    href: FUNNEL,
    money: true,
    load: async (context) => ({
      value: (await monthSales(context)).reduce((sum, row) => sum + (row.deal?.value ?? 0), 0),
    }),
  },
  {
    id: "payments_due",
    label: "Vendas a receber",
    group: "Vendas",
    size: "small",
    href: FUNNEL,
    money: true,
    load: async ({ db }) => {
      const { data, error } = await db.from("deals").select("value").not("payment_due_date", "is", null).limit(1000);
      if (error) throw new Error(error.message);
      return { value: ((data ?? []) as { value: number | null }[]).reduce((sum, row) => sum + (row.value ?? 0), 0) };
    },
  },
  { id: "contracts_sent", label: "Contratos enviados no mês", group: "Contratos", size: "small", href: "/central/fluxos", masterOnly: true, load: async ({ contracts }) => ({ value: (await contracts()).sent }) },
  { id: "contracts_form", label: "Esperando dados do cliente", group: "Contratos", size: "small", href: "/central/fluxos", masterOnly: true, load: async ({ contracts }) => ({ value: (await contracts()).awaiting_form }) },
  { id: "contracts_waiting", label: "Esperando assinatura", group: "Contratos", size: "small", href: "/central/fluxos", masterOnly: true, load: async ({ contracts }) => ({ value: (await contracts()).awaiting_signatures }) },
  { id: "contracts_signed", label: "Contratos concluídos", group: "Contratos", size: "small", href: "/central/fluxos", masterOnly: true, load: async ({ contracts }) => ({ value: (await contracts()).completed }) },
  { id: "open_conversations", label: "Conversas abertas", group: "Conversas", size: "small", href: "/inbox", fromMetrics: (m) => ({ value: m.activeConversations.current, delta: m.activeConversations.previous }) },
  {
    id: "unread_conversations",
    label: "Conversas não lidas",
    group: "Conversas",
    size: "small",
    href: "/inbox",
    load: async ({ db }) => ({
      value: await count(db.from("conversations").select("id", { count: "exact", head: true }).gt("unread_count", 0)),
    }),
  },
  { id: "messages_today", label: "Mensagens enviadas hoje", group: "Conversas", size: "small", href: "/inbox", fromMetrics: (m) => versus(m.messagesSentToday) },
  { id: "funnel_value", label: "Valor em aberto no funil", group: "Painéis grandes", size: "wide", href: FUNNEL },
  { id: "messages_chart", label: "Gráfico de mensagens", group: "Painéis grandes", size: "wide", href: "/inbox" },
  { id: "stages_chart", label: "Leads por etapa", group: "Painéis grandes", size: "wide", href: FUNNEL },
  { id: "response_time", label: "Tempo de resposta", group: "Painéis grandes", size: "wide", href: "/inbox" },
  { id: "activity", label: "Atividade recente", group: "Painéis grandes", size: "wide", href: "/dashboard" },
];

const BY_ID = new Map(HOME_BLOCKS.map((block) => [block.id, block]));
const STAGE_PREFIX = "stage:";

export const stageBlockId = (stageId: string): HomeBlockId => `${STAGE_PREFIX}${stageId}`;

/** Null when the block is unknown, its stage is gone or the user cannot see it. */
export function resolveHomeBlock(id: HomeBlockId, stages: HomeStage[], isMaster: boolean): HomeBlockDefinition | null {
  if (id.startsWith(STAGE_PREFIX)) {
    const stage = stages.find((item) => stageBlockId(item.id) === id);
    if (!stage) return null;
    return {
      id,
      label: stage.name,
      group: "Leads",
      size: "small",
      href: `${FUNNEL}&pipeline=${stage.pipeline_id}&stage=${stage.id}`,
      load: async ({ db }) => ({ value: await count(countDeals(db).eq("stage_id", stage.id)) }),
    };
  }
  const block = BY_ID.get(id);
  return block && (!block.masterOnly || isMaster) ? block : null;
}

export function defaultHomeBlocks(isMaster: boolean): HomeBlockId[] {
  return [
    "funnel_value",
    "contacts_today",
    "mql_month",
    "open_conversations",
    isMaster ? "contracts_sent" : "ad_leads_today",
    "messages_chart",
    "stages_chart",
    "response_time",
    "activity",
  ];
}

/** Layout saved on the user's login, one per account. Null = never edited. */
export function savedHomeBlocks(user: User | null, accountId: string | null): HomeBlockId[] | null {
  const all = user?.user_metadata?.home_blocks as Record<string, unknown> | undefined;
  const saved = accountId ? all?.[accountId] : null;
  if (!Array.isArray(saved)) return null;
  return [...new Set(saved.filter((id): id is string => typeof id === "string" && id.length < 60))].slice(0, 40);
}

export async function saveHomeBlocks(db: SupabaseClient, user: User, accountId: string, blocks: HomeBlockId[] | null): Promise<boolean> {
  const all = { ...((user.user_metadata?.home_blocks as Record<string, unknown> | undefined) ?? {}) };
  if (blocks) all[accountId] = blocks;
  else delete all[accountId];
  const { error } = await db.auth.updateUser({ data: { home_blocks: all } });
  return !error;
}

export async function loadHomeStages(db: SupabaseClient): Promise<HomeStage[]> {
  const { data, error } = await db
    .from("pipeline_stages")
    .select("id, name, color, position, stage_type, pipeline_id, pipeline:pipelines(name)")
    .order("position");
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as HomeStage[];
}

/** One request shared by every contract block of the same load. */
export function contractSummaryLoader(): () => Promise<ContractSummary> {
  let pending: Promise<ContractSummary> | null = null;
  return () => {
    pending ??= fetch(`/api/contracts?summary=1&since=${encodeURIComponent(monthStart().toISOString())}`, { cache: "no-store" }).then(
      async (response) => {
        if (!response.ok) throw new Error(`contracts summary: ${response.status}`);
        return ((await response.json()) as { summary: ContractSummary }).summary;
      },
    );
    return pending;
  };
}
