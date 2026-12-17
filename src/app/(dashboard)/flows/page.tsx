"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MessageCircle, Plus, Trash2 } from "lucide-react";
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

  if (loading) {
    return (
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" aria-busy>
        {[0, 1, 2].map((i) => <div key={i} className="crm-skeleton h-52 !rounded-3xl" />)}
      </div>
    );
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

  if (flows.length === 0) return <div className="mx-auto max-w-6xl">{starter}</div>;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-[15px] text-muted-foreground">
          {flows.filter((flow) => flow.status === "active").length} de {flows.length} no ar
        </p>
        <GatedButton canAct={canCreate} gateReason="criar fluxos" onClick={() => setCreateOpen(true)} className="h-11 rounded-full px-5">
          <Plus className="size-4" />
          {t("newFlow")}
        </GatedButton>
      </div>
      <div className="crm-stagger grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {flows.map((flow) => (
          <FlowCard
            key={flow.id}
            flow={flow}
            onEdit={() => router.push(`/flows/${flow.id}`)}
            onDelete={() => handleDelete(flow)}
            t={t}
          />
        ))}
      </div>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-3xl bg-card p-0 sm:max-w-5xl">
          <DialogHeader className="sr-only">
            <DialogTitle>{t("createTitle")}</DialogTitle>
          </DialogHeader>
          {starter}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FlowCard({
  flow,
  onEdit,
  onDelete,
  t,
}: {
  flow: FlowRow;
  onEdit: () => void;
  onDelete: () => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const keywords = flow.trigger_type === "keyword" && Array.isArray(flow.trigger_config.keywords)
    ? (flow.trigger_config.keywords as string[])
    : [];
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-3xl bg-card transition-transform duration-300 ease-out hover:-translate-y-1">
      {/* How the customer starts it. */}
      <div className="inbox-chat-surface flex min-h-28 flex-wrap content-center items-center justify-end gap-1.5 px-5 py-5">
        {keywords.length > 0 ? (
          keywords.slice(0, 4).map((word) => (
            <span key={word} className="max-w-full truncate wa-out rounded-xl rounded-tr-sm px-3 py-1.5 text-sm">{word}</span>
          ))
        ) : (
          <span className="flex items-center gap-2 wa-in rounded-xl px-3 py-1.5 text-sm">
            <MessageCircle className="size-4" aria-hidden />
            {describeTrigger(flow, t)}
          </span>
        )}
      </div>
      <div className="flex flex-1 items-end gap-2 p-5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-foreground">
            <button type="button" data-warm-href={`/flows/${flow.id}`} onClick={onEdit} className="outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-4 focus-visible:after:ring-primary/30">{flow.name}</button>
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <i className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_DOTS[flow.status] }} aria-hidden />
            <span className="truncate">
              {STATUS_LABELS(t)[flow.status]} · {t("runCount", { count: flow.execution_count })}
              {flow.last_executed_at ? `, última ${formatDistanceToNow(new Date(flow.last_executed_at), { addSuffix: true, locale: ptBR })}` : ""}
            </span>
          </p>
        </div>
        <button type="button" onClick={onDelete} aria-label={`${t("delete")} ${flow.name}`} className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-all hover:bg-destructive/10 hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100">
          <Trash2 className="size-4" />
        </button>
      </div>
    </article>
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
