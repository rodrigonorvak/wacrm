"use client";

import { PageBar } from "@/components/layout/page-bar";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  CircleCheck,
  CircleAlert,
  Clock,
  UserPlus,
  PlayCircle,
  PauseCircle,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { format, formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { ACTIONS, type ActionKind } from "@/lib/flows/actions";
import { useNodeTitle } from "@/components/flows/node-text";
import { cn } from "@/lib/utils";

/**
 * Run history viewer.
 *
 * Lists the 50 most recent runs for a flow, newest first. Each row
 * collapses to a one-liner (contact + status + time); expanding shows
 * the full `flow_run_events` timeline for that run — useful for
 * debugging "why didn't my flow advance?" by surfacing the engine's
 * own log.
 */

interface RunRow {
  id: string;
  status:
    | "active"
    | "completed"
    | "handed_off"
    | "timed_out"
    | "paused_by_agent"
    | "failed";
  current_node_key: string | null;
  resume_at: string | null;
  started_at: string;
  last_advanced_at: string;
  ended_at: string | null;
  end_reason: string | null;
  vars: Record<string, unknown>;
  reprompt_count: number;
  contact: { id: string; name: string | null; phone: string } | null;
}

interface EventRow {
  flow_run_id: string;
  event_type: string;
  node_key: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

interface StepRow {
  node_key: string;
  node_type: string;
  config: Record<string, unknown>;
}

const STATUS_META: Record<
  RunRow["status"],
  { label: string; classes: string; icon: typeof Clock }
> = {
  active: {
    label: "Em andamento",
    classes: "border-transparent bg-emerald-600/10 text-[var(--flow-yes)]",
    icon: PlayCircle,
  },
  completed: {
    label: "Concluída",
    classes: "border-transparent bg-muted text-muted-foreground",
    icon: CircleCheck,
  },
  handed_off: {
    label: "Passada para a equipe",
    classes: "border-transparent bg-amber-500/15 text-[var(--flow-warn)]",
    icon: UserPlus,
  },
  timed_out: {
    label: "Tempo esgotado",
    classes: "border-transparent bg-muted/60 text-muted-foreground",
    icon: Clock,
  },
  paused_by_agent: {
    label: "Pausada pelo atendente",
    classes: "border-transparent bg-muted text-muted-foreground",
    icon: PauseCircle,
  },
  failed: {
    label: "Falhou",
    classes: "border-transparent bg-destructive/10 text-[var(--flow-no)]",
    icon: CircleAlert,
  },
};

export default function FlowRunsPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const t = useTranslations("Flows.logs");
  const tEdit = useTranslations("Flows.edit");

  const [flow, setFlow] = useState<{ id: string; name: string } | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [nodes, setNodes] = useState<StepRow[]>([]);
  const nodeTitle = useNodeTitle();
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/flows/${params.id}/runs`);
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error(`Falha: ${res.status}`);
        const json = (await res.json()) as {
          flow: { id: string; name: string };
          runs: RunRow[];
          events: EventRow[];
          nodes?: StepRow[];
        };
        if (!cancelled) {
          setFlow(json.flow);
          setRuns(json.runs ?? []);
          setEvents(json.events ?? []);
          setNodes(json.nodes ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error(err);
          toast.error(t("loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  const stepName = (key: string) => {
    const node = nodes.find((n) => n.node_key === key);
    return node ? nodeTitle(node) : t("removedNode");
  };

  function toggle(runId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (notFound || !flow) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">{tEdit("notFound")}</p>
        <button
          type="button"
          data-warm-href="/flows"
          onClick={() => router.push("/flows")}
          className="text-sm text-primary hover:opacity-80"
        >
          {tEdit("backToFlows")}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageBar
        title={t("title")}
        parents={[{ href: `/flows/${flow.id}`, label: flow.name }]}
        className="mb-4"
      />

      {runs.length === 0 ? (
        <div className="rounded-3xl bg-card px-6 py-12 text-center text-sm text-muted-foreground">
          {t("emptyState")}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {runs.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              events={events.filter((e) => e.flow_run_id === run.id)}
              expanded={expanded.has(run.id)}
              onToggle={() => toggle(run.id)}
              stepName={stepName}
              t={t}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RunCard({
  run,
  events,
  expanded,
  onToggle,
  stepName,
  t,
}: {
  run: RunRow;
  events: EventRow[];
  expanded: boolean;
  onToggle: () => void;
  stepName: (key: string) => string;
  t: ReturnType<typeof useTranslations>;
}) {
  const meta = STATUS_META[run.status];
  const StatusIcon = meta.icon;
  const contactLabel =
    run.contact?.name?.trim() || run.contact?.phone || t("unknownContact");
  const duration = run.ended_at
    ? formatDistanceToNow(new Date(run.ended_at), {
        addSuffix: false,
        locale: ptBR,
      })
    : null;
  return (
    <div className="rounded-2xl bg-card">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-5 py-4 text-left"
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium text-foreground">
              {contactLabel}
            </span>
            <Badge variant="outline" className={cn("gap-1", meta.classes)}>
              <StatusIcon className="h-3 w-3" />
              {t(
                run.status === "active"
                  ? "statusActive"
                  : run.status === "completed"
                  ? "statusCompleted"
                  : run.status === "handed_off"
                  ? "statusHandedOff"
                  : run.status === "timed_out"
                  ? "statusTimedOut"
                  : run.status === "paused_by_agent"
                  ? "statusPaused"
                  : "statusFailed"
              )}
            </Badge>
            {run.status === "active" && run.current_node_key && (
              <span className="truncate text-[13px] text-muted-foreground">
                {stepName(run.current_node_key)}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
            <span>{t("started", { time: format(new Date(run.started_at), "PP p", { locale: ptBR }) })}</span>
            {run.status === "active" && run.resume_at && (
              <span>
                · {t("resumesAt", { time: format(new Date(run.resume_at), "PP p", { locale: ptBR }) })}
              </span>
            )}
            {run.reprompt_count > 0 && (
              <span>· {t("reprompts", { count: run.reprompt_count })}</span>
            )}
            {duration && <span>· {t("ranFor", { duration })}</span>}
          </div>
        </div>
      </button>
      {expanded && (
        <div className="border-t border-border px-4 py-3">
          {Object.keys(run.vars).length > 0 && (
            <details className="mb-3">
              <summary className="cursor-pointer text-xs text-muted-foreground">
                {t("capturedVars", { count: Object.keys(run.vars).length })}
              </summary>
              <pre className="mt-2 overflow-x-auto rounded-md bg-background p-2 text-[11px] text-muted-foreground">
                {JSON.stringify(run.vars, null, 2)}
              </pre>
            </details>
          )}
          <div className="flex flex-col gap-1">
            {events.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("noEvents")}
              </p>
            ) : (
              events.map((ev, ix) => <EventLine key={ix} ev={ev} stepName={stepName} t={t} />)
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const REASONS: Record<string, string> = {
  reply_window_closed: "a pessoa não escreveu nas últimas 24 horas",
  restarted: "a pessoa começou este fluxo de novo",
  moved_to_flow: "foi para outra automação",
  flow_not_active: "a outra automação está parada",
  flow_loop: "uma automação chamava a outra sem parar",
  bot_paused: "automações pausadas nesta conversa",
  ai_off: "a IA da empresa está desligada",
  ai_failed: "a IA não respondeu",
  ai_reply_limit: "a IA chegou ao limite de respostas",
  action_failed: "uma ação não foi feita",
  resumed_too_late: "a espera passou muito da hora",
};

const EVENT_NAMES = new Set([
  "started", "node_entered", "message_sent", "reply_received", "fallback_fired", "handoff",
  "timeout", "error", "completed", "waiting", "resumed",
]);

function EventLine({
  ev,
  stepName,
  t,
}: {
  ev: EventRow;
  stepName: (key: string) => string;
  t: ReturnType<typeof useTranslations>;
}) {
  const reason = ev.payload.reason ?? ev.payload.error;
  const { action, random_path: path, ai_result: result } = ev.payload;
  const what = typeof action === "string" ? ACTIONS[action as ActionKind]?.label
    : typeof path === "string" ? `caminho ${path}`
    : result === "done" ? "a IA conseguiu" : result === "failed" ? "a IA não conseguiu" : undefined;
  const why = REASONS[String(reason)] ?? reason;
  const detail = [what, why].filter(Boolean).join(": ") || null;
  return (
    <div className="flex items-baseline gap-3 py-1 text-[13px]">
      <span className="w-16 shrink-0 tabular-nums text-muted-foreground">
        {format(new Date(ev.created_at), "HH:mm:ss")}
      </span>
      <span className={cn("shrink-0 font-medium", ev.event_type === "error" && "text-[var(--flow-no)]")}>
        {t(`events.${EVENT_NAMES.has(ev.event_type) ? ev.event_type : "other"}`)}
      </span>
      <span className="min-w-0 truncate text-muted-foreground">
        {ev.node_key && stepName(ev.node_key)}
        {detail != null && ` (${String(detail).slice(0, 80)})`}
      </span>
    </div>
  );
}
