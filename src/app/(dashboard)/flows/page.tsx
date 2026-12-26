"use client";

import { PageBar } from "@/components/layout/page-bar";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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

/**
 * Flows list page.
 *
 * Open to every authenticated user. Flows is in soft-GA — the "Beta"
 * chip in the header is the only remaining signal that the surface
 * is new. The previous per-account beta gate was removed in PR #134.
 */

interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: { keywords?: string[] } | Record<string, unknown>;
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
  const [flows, setFlows] = useState<FlowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState<FlowChannel>("whatsapp");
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
        const flowsJson = (await flowsRes.json()) as { flows: FlowRow[] };
        if (!cancelled) setFlows(flowsJson.flows ?? []);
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

  async function handleCreate(name: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          trigger_type: "keyword",
          trigger_config: { keywords: [] },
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
        body: JSON.stringify({ template_slug: slug }),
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

  const starter = (
    <FlowStarter
      templates={templates}
      canCreate={canCreate}
      creating={creating}
      onUse={handleUseTemplate}
      onBlank={handleCreate}
    />
  );

  // Every flow runs on WhatsApp until the other channels are connected.
  const onWhatsApp = channel === "whatsapp";

  return (
    <div className="mx-auto max-w-6xl">
      <PageBar className="mb-4 justify-end">
        {onWhatsApp && (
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
            {flows.length > 0 && (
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
            whatsapp: loading
              ? ""
              : t("onAir", {
                  active: flows.filter((flow) => flow.status === "active").length,
                  total: flows.length,
                }),
            instagram: t("channelOff"),
            messenger: t("channelOff"),
          }}
        />
      </div>

      {!onWhatsApp ? (
        <div className="flex flex-col items-center px-6 py-14 text-center">
          <h2 className="text-base font-semibold text-foreground">
            {t("channelOffTitle", { channel: channel === "instagram" ? "Instagram" : "Messenger" })}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t("channelOffText")}</p>
        </div>
      ) : loading ? (
        <div className="space-y-px overflow-hidden rounded-2xl" aria-busy>
          {[0, 1, 2].map((i) => <div key={i} className="crm-skeleton h-16 !rounded-none" />)}
        </div>
      ) : flows.length === 0 ? (
        starter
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
        <DialogContent className="max-h-[92dvh] overflow-y-auto p-0 sm:max-w-5xl sm:p-0">
          <DialogHeader className="sr-only">
            <DialogTitle>{t("createTitle")}</DialogTitle>
          </DialogHeader>
          {starter}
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
  if (flow.trigger_type === "keyword") {
    const keywords = Array.isArray(flow.trigger_config.keywords)
      ? (flow.trigger_config.keywords as string[])
      : [];
    if (keywords.length === 0) return t("triggerKeywordNone");
    return t("triggerKeyword", { keywords: keywords.join(", ") });
  }
  if (flow.trigger_type === "first_inbound_message") {
    return t("triggerFirstInbound");
  }
  return t("triggerManual");
}
