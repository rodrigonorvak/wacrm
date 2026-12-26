"use client";

import { PageBar } from "@/components/layout/page-bar";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { EllipsisVertical, History, PauseCircle, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import { useTranslations } from "next-intl";
import { useCan } from "@/hooks/use-can";
import { GatedButton } from "@/components/ui/gated-button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FlowStarter, type FlowTemplateOption } from "@/components/flows/flow-starter";
import type { FlowChannel } from "@/components/flows/channel-icons";
import { ChannelCards } from "@/components/flows/channel-cards";
import { flowsHref } from "@/components/flows/shared";
import { PauseSetting } from "@/components/flows/pause-setting";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { TRIGGERS, triggerDetail } from "@/components/flows/triggers";
import { flowTriggers, newFlowTrigger, triggerWords, type FlowTrigger, type TriggerId } from "@/lib/flows/triggers";
import type { FlowTriggerType } from "@/lib/flows/types";

/**
 * Flows list page.
 *
 * Open to every authenticated user. Flows is in soft-GA — the "Beta"
 * chip in the header is the only remaining signal that the surface
 * is new. The previous per-account beta gate was removed in PR #134.
 */

interface FlowRow {
  id: string;
  channel?: "whatsapp" | "instagram";
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: FlowTriggerType;
  trigger_config: Record<string, unknown>;
  triggers?: FlowTrigger[];
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

const STATUS_LABELS = (t: ReturnType<typeof useTranslations>): Record<FlowRow["status"], string> => ({
  draft: t("statusDraft"),
  active: t("statusActive"),
  archived: t("statusArchived"),
});

const STATUS_DOTS: Record<FlowRow["status"], string> = {
  draft: "#d97706",
  active: "#0b9b76",
  archived: "#94a3b8",
};

export default function FlowsPage() {
  const router = useRouter();
  const canCreate = useCan("send-messages");
  const t = useTranslations("Flows.list");
  const [allFlows, setFlows] = useState<FlowRow[]>([]);
  const [instagram, setInstagram] = useState<"connected" | "reconnect" | "off">("off");
  const [loading, setLoading] = useState(true);
  // In the address, so leaving a flow comes back to its channel.
  const fromAddress = useSearchParams().get("canal") === "instagram" ? "instagram" : "whatsapp";
  const [messenger, setMessenger] = useState(false);
  const channel: FlowChannel = messenger ? "messenger" : fromAddress;
  const setChannel = (next: FlowChannel) => {
    setMessenger(next === "messenger");
    if (next !== "messenger" && next !== fromAddress) router.replace(flowsHref(next), { scroll: false });
  };
  const flowsOf = (id: FlowChannel) => allFlows.filter((flow) => (flow.channel ?? "whatsapp") === id);
  const flows = flowsOf(channel);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<FlowTemplateOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [flowsRes, tmplRes] = await Promise.all([
          fetch("/api/flows"),
          fetch("/api/flows/templates"),
        ]);
        if (!flowsRes.ok) {
          throw new Error(`Não foi possível carregar os fluxos: ${flowsRes.status}`);
        }
        const flowsJson = (await flowsRes.json()) as {
          flows: FlowRow[];
          instagram?: typeof instagram;
        };
        if (!cancelled) {
          setFlows(flowsJson.flows ?? []);
          setInstagram(flowsJson.instagram ?? "off");
        }
        // Templates endpoint is forward-looking — if it 404s on an
        // older deployment, gracefully fall through.
        if (tmplRes.ok) {
          const tmplJson = (await tmplRes.json()) as {
            templates: FlowTemplateOption[];
          };
          if (!cancelled) setTemplates(tmplJson.templates ?? []);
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
  }, []);

  async function handleCreate(trigger?: TriggerId) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Sem título",
          channel,
          triggers: trigger ? [newFlowTrigger(trigger)] : [],
        }),
      });
      if (!res.ok) throw new Error(`Não foi possível criar: ${res.status}`);
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      console.error(err);
      toast.error(t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleUseTemplate(slug: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template_slug: slug, channel }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Não foi possível duplicar: ${res.status}`);
      }
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("cloneError");
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(flow: FlowRow) {
    const yes = await confirmAction(t("deleteConfirm", { name: flow.name }));
    if (!yes) return;
    try {
      const res = await fetch(`/api/flows/${flow.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Não foi possível excluir: ${res.status}`);
      setFlows((prev) => prev.filter((f) => f.id !== flow.id));
      toast.success(t("deleteSuccess"));
    } catch (err) {
      console.error(err);
      toast.error(t("deleteError"));
    }
  }

  async function handlePause(flow: FlowRow) {
    try {
      const res = await fetch(`/api/flows/${flow.id}/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setFlows((prev) => prev.map((f) => (f.id === flow.id ? { ...f, status: "draft" } : f)));
      toast.success(t("paused"));
    } catch (err) {
      console.error(err);
      toast.error(t("pauseFlowError"));
    }
  }

  const starter = (inDialog: boolean) => channel !== "messenger" && (
    <FlowStarter
      channel={channel}
      templates={templates}
      canCreate={canCreate}
      creating={creating}
      onUse={handleUseTemplate}
      onQuick={(start, preset) => router.push(`/flows/quick?inicio=${start}&modelo=${preset}`)}
      inDialog={inDialog}
      onBlank={handleCreate}
    />
  );

  const instagramOn = instagram === "connected";
  // Flows made before a disconnection stay in view.
  const available =
    channel === "whatsapp" || (channel === "instagram" && (loading || instagramOn || flows.length > 0));
  const canAdd = channel === "whatsapp" || instagramOn;
  const onAir = (id: FlowChannel) =>
    t("onAir", {
      active: flowsOf(id).filter((flow) => flow.status === "active").length,
      total: flowsOf(id).length,
    });
  const reconnect = (
    <Link href="/settings?tab=plugins&plugin=instagram" className="font-semibold text-primary hover:underline">
      {t("openPlugins")}
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <PageBar className="mb-4 justify-end">
        {available && (
          <div className="flex items-center gap-2 max-lg:ml-auto">
            <Popover>
              <PopoverTrigger
                aria-label={t("settings")}
                title={t("settings")}
                className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted max-lg:size-11"
              >
                <SlidersHorizontal className="size-[18px]" />
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-4">
                <PauseSetting />
              </PopoverContent>
            </Popover>
            {flows.length > 0 && canAdd && (
              <GatedButton canAct={canCreate} gateReason="criar fluxos" onClick={() => setCreateOpen(true)} className="max-lg:h-11 max-lg:px-5">
                <Plus className="size-4" />
                {t("newFlow")}
              </GatedButton>
            )}
          </div>
        )}
      </PageBar>

      <div className="mb-6">
        <ChannelCards
          value={channel}
          onChange={setChannel}
          notes={{
            whatsapp: loading ? "" : onAir("whatsapp"),
            instagram: loading
              ? ""
              : instagramOn
                ? flowsOf("instagram").length > 0 ? onAir("instagram") : t("channelOn")
                : t(instagram === "reconnect" ? "channelReconnect" : "channelOff"),
            messenger: t("channelOff"),
          }}
        />
      </div>

      {channel === "instagram" && !loading && !instagramOn && flows.length > 0 && (
        <p className="mb-4 rounded-2xl bg-card px-5 py-3.5 text-sm text-foreground">
          {t("instagramStopped")} {reconnect}
        </p>
      )}

      {!available ? (
        <div className="flex flex-col items-center px-6 py-14 text-center">
          <h2 className="text-base font-semibold text-foreground">
            {t("channelOffTitle", { channel: channel === "instagram" ? "Instagram" : "Messenger" })}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t(channel === "instagram" ? "instagramOffText" : "channelOffText")}</p>
          {channel === "instagram" && <p className="mt-4 text-sm">{reconnect}</p>}
        </div>
      ) : loading ? (
        <div className="space-y-px overflow-hidden rounded-2xl" aria-busy>
          {[0, 1, 2].map((i) => <div key={i} className="crm-skeleton h-16 !rounded-none" />)}
        </div>
      ) : flows.length === 0 ? (
        starter(false)
      ) : (
        <div className="overflow-hidden rounded-2xl bg-card">
          <div className={`${ROW} h-10 border-b border-border text-xs text-muted-foreground max-lg:hidden`}>
            <span>{t("colName")}</span>
            <span>{t("colTrigger")}</span>
            <span>{t("colStatus")}</span>
            <span className="text-right">{t("colRuns")}</span>
            <span>{t("colLastRun")}</span>
            <span />
          </div>
          <ul className="divide-y divide-border">
            {flows.map((flow) => (
              <FlowListRow
                key={flow.id}
                flow={flow}
                onEdit={() => router.push(`/flows/${flow.id}`)}
                onRuns={() => router.push(`/flows/${flow.id}/runs`)}
                onPause={() => void handlePause(flow)}
                onDelete={() => handleDelete(flow)}
                canEdit={canCreate}
                t={t}
              />
            ))}
          </ul>
        </div>
      )}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[92dvh] overflow-hidden p-0 sm:max-w-5xl sm:rounded-xl sm:p-0">
          <DialogHeader className="sr-only">
            <DialogTitle>{t("createTitle")}</DialogTitle>
          </DialogHeader>
          {starter(true)}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const ROW =
  "grid grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_6.5rem_5.5rem_8.5rem_2.25rem] items-center gap-4 px-5";

function FlowListRow({
  flow,
  onEdit,
  onRuns,
  onPause,
  onDelete,
  canEdit,
  t,
}: {
  flow: FlowRow;
  onEdit: () => void;
  onRuns: () => void;
  onPause: () => void;
  onDelete: () => void;
  canEdit: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const lastRun = flow.last_executed_at
    ? formatDistanceToNow(new Date(flow.last_executed_at), { addSuffix: true, locale: ptBR })
    : t("neverRan");
  return (
    <li className={`${ROW} relative min-h-16 text-[13px] text-muted-foreground transition-colors hover:bg-muted/60 max-lg:grid-cols-[minmax(0,1fr)_auto_2.25rem] max-lg:gap-3 max-lg:px-4`}>
      <button
        type="button"
        data-warm-href={`/flows/${flow.id}`}
        onClick={onEdit}
        className="truncate text-left text-sm font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-primary/40 focus-visible:after:ring-inset"
      >
        {flow.name}
      </button>
      <span className="truncate max-lg:hidden">{describeTrigger(flow, t)}</span>
      <span className="flex items-center gap-1.5">
        <i className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_DOTS[flow.status] }} aria-hidden />
        {STATUS_LABELS(t)[flow.status]}
      </span>
      <span className="text-right tabular-nums max-lg:hidden">{flow.execution_count}</span>
      <span className="truncate max-lg:hidden">{lastRun}</span>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("rowMenu", { name: flow.name })}
          className="relative z-10 flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted"
        >
          <EllipsisVertical className="size-[18px]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={onRuns} className="gap-2.5 py-2">
            <History className="size-4" />
            {t("seeRuns")}
          </DropdownMenuItem>
          {flow.status === "active" && canEdit && (
            <DropdownMenuItem onClick={onPause} className="gap-2.5 py-2">
              <PauseCircle className="size-4" />
              {t("pauseFlow")}
            </DropdownMenuItem>
          )}
          {canEdit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onDelete} className="gap-2.5 py-2 text-[var(--flow-no)] focus:text-[var(--flow-no)]">
                <Trash2 className="size-4" />
                {t("delete")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function describeTrigger(flow: FlowRow, t: ReturnType<typeof useTranslations>): string {
  const [first, ...others] = flowTriggers(flow);
  if (!first) return "Sem gatilho";
  const more = others.length > 0 ? ` e mais ${others.length}` : "";
  // The column is narrow: with several, the name and the count say more.
  if (first.name || more) return (first.name ?? TRIGGERS[first.type].name) + more;
  if (first.type === "first_inbound_message") return t("triggerFirstInbound");
  const { mode, match_type } = first.config;
  if (first.type === "keyword" && mode !== "intent" && (match_type ?? "contains") === "contains") {
    const keywords = triggerWords(first.config);
    return keywords.length === 0 ? t("triggerKeywordNone") : t("triggerKeyword", { keywords: keywords.join(", ") });
  }
  return `${TRIGGERS[first.type].name}: ${triggerDetail(first.type, first.config)}`;
}
