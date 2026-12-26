"use client";

import { ThemeToggle } from "@/components/layout/theme-toggle";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Eye, Loader2, Rocket, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FormRunner, fontHref } from "@/components/forms/form-runner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { setCachedForms, getCachedForms } from "@/lib/forms/forms-cache";
import { publicFormUrl } from "@/lib/forms/url";
import type { FormField, FormRow } from "@/lib/forms/types";
import { cn } from "@/lib/utils";
import { QuestionsTab } from "./questions-tab";
import { OptionsTab } from "./options-tab";
import { ShareTab } from "./share-tab";
import { ResponsesTab } from "./responses-tab";
import { PublishDialog } from "./publish-dialog";
import { useCrmTargets } from "./use-crm-targets";

export type EditorTab = "editor" | "options" | "share" | "responses";

const TABS: { id: EditorTab; label: string }[] = [
  { id: "editor", label: "Editor" },
  { id: "options", label: "Opções" },
  { id: "share", label: "Compartilhar" },
  { id: "responses", label: "Respostas" },
];

type SaveState = "saved" | "saving" | "error";

export function FormEditor({ initial }: { initial: FormRow }) {
  const { accountId } = useAuth();
  const [form, setForm] = useState<FormRow>(initial);
  const [tab, setTab] = useState<EditorTab>("editor");
  const [selectedId, setSelectedId] = useState<string | null>(initial.fields[0]?.id ?? null);
  const [saveError, setSaveError] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [published, setPublished] = useState(false);
  const crm = useCrmTargets(form.pipeline_id);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(pickSaved(initial)));
  const snapshot = useMemo(() => JSON.stringify(pickSaved(form)), [form]);
  const saveState: SaveState = saveError ? "error" : snapshot !== savedSnapshot ? "saving" : "saved";

  const update = useCallback((patch: Partial<FormRow>) => {
    setForm((current) => ({ ...current, ...patch }));
  }, []);
  const setFields = useCallback((fields: FormField[]) => {
    setForm((current) => ({ ...current, fields }));
  }, []);

  // Autosave: every change goes to the draft a moment after typing stops.
  useEffect(() => {
    if (snapshot === savedSnapshot) return;
    const timer = window.setTimeout(async () => {
      const payload = { ...pickSaved(form), updated_at: new Date().toISOString() };
      const { error } = await createClient().from("forms").update(payload).eq("id", form.id);
      if (error) {
        setSaveError(true);
        if (error.code === "23505") toast.error("Esse endereço já está em uso. Escolha outro.");
        return;
      }
      setSaveError(false);
      setSavedSnapshot(snapshot);
      if (accountId) {
        const cached = getCachedForms(accountId);
        if (cached) {
          setCachedForms(
            accountId,
            cached.map((item) =>
              item.id === form.id ? { ...item, title: form.title, slug: form.slug, theme: form.theme, updated_at: payload.updated_at } : item,
            ),
          );
        }
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [form, snapshot, savedSnapshot, accountId]);

  const hasUnpublished = useMemo(
    () => form.status === "published" && JSON.stringify(form.fields) !== JSON.stringify(form.published_fields),
    [form.fields, form.published_fields, form.status],
  );

  const doPublish = async (patch: Partial<FormRow> = {}) => {
    const next = { ...form, ...patch };
    const now = new Date().toISOString();
    const payload = {
      ...pickSaved(next),
      status: "published" as const,
      published_fields: next.fields,
      published_at: now,
      updated_at: now,
    };
    const { error } = await createClient().from("forms").update(payload).eq("id", form.id);
    if (error) {
      toast.error(error.code === "23505" ? "Esse endereço já está em uso. Escolha outro em Opções." : "Não foi possível publicar");
      return false;
    }
    setSavedSnapshot(JSON.stringify(pickSaved(next)));
    setSaveError(false);
    setForm({ ...next, status: "published", published_fields: next.fields, published_at: now });
    setPublished(true);
    return true;
  };

  const onPublishClick = () => {
    if (!form.fields.some((f) => f.type !== "thankyou")) {
      toast.error("Adicione pelo menos uma pergunta antes de publicar");
      return;
    }
    setPublishOpen(true);
  };

  const selectedIndex = Math.max(
    form.fields.findIndex((f) => f.id === selectedId),
    0,
  );
  const fontLink = fontHref(form.theme?.font ?? "Inter");

  return (
    <div className="-m-4 flex h-[calc(100dvh-4rem)] flex-col overflow-hidden sm:-m-6 lg:!m-0 lg:!h-full max-lg:h-[calc(100dvh-4rem-4rem)]">
      {fontLink && <link rel="stylesheet" href={fontLink} />}
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-3 lg:px-5">
        <Link
          href="/forms"
          aria-label="Voltar para os formulários"
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1 lg:flex-none lg:basis-64">
          <p className="truncate text-sm font-semibold text-foreground">{form.title}</p>
          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            {saveState === "saving" ? (
              <>
                <Loader2 className="size-3 animate-spin" /> Salvando…
              </>
            ) : saveState === "error" ? (
              <span className="text-destructive">Não salvo</span>
            ) : (
              <>
                <Check className="size-3" /> Salvo
              </>
            )}
          </p>
        </div>
        <nav className="hidden flex-1 justify-center gap-1 md:flex">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "relative rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                tab === item.id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {form.status === "published" && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Copiar link"
              onClick={async () => {
                await navigator.clipboard.writeText(publicFormUrl(form.slug)).catch(() => undefined);
                toast.success("Link copiado");
              }}
            >
              <Share2 />
            </Button>
          )}
          <Button variant="outline" onClick={() => setPreviewOpen(true)}>
            <Eye />
            Ver
          </Button>
          <Button onClick={onPublishClick}>
            <Rocket />
            {form.status === "published" ? (hasUnpublished ? "Publicar alterações" : "Publicar") : "Publicar"}
          </Button>
          <ThemeToggle className="size-9 border-0 bg-transparent shadow-none hover:bg-muted max-lg:hidden" />
        </div>
      </div>
      <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-card/60 px-3 py-1.5 md:hidden">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-sm font-medium",
              tab === item.id ? "bg-primary/10 text-primary" : "text-muted-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {hasUnpublished && tab === "editor" && (
        <div className="flex shrink-0 items-center justify-center gap-2 bg-amber-500/10 px-4 py-1.5 text-xs font-medium text-amber-700">
          Existe um rascunho não publicado. Clique em “Publicar alterações” para colocar no ar.
        </div>
      )}

      <div key={tab} className="form-field-enter min-h-0 flex-1">
        {tab === "editor" && (
          <QuestionsTab
            form={form}
            setFields={setFields}
            selectedId={selectedId}
            onSelect={setSelectedId}
            crm={crm}
          />
        )}
        {tab === "options" && <OptionsTab form={form} update={update} crm={crm} />}
        {tab === "share" && <ShareTab form={form} onGoToEditor={() => setTab("editor")} onPublish={onPublishClick} />}
        {tab === "responses" && <ResponsesTab form={form} />}
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="h-[88dvh] w-[min(1100px,calc(100vw-2rem))] gap-0 overflow-hidden p-0 sm:max-w-none sm:p-0">
          <DialogTitle className="sr-only">Pré-visualização</DialogTitle>
          <div className="h-full overflow-y-auto">
            <FormRunner
              key={`${previewOpen}-${selectedIndex}`}
              fields={form.fields}
              theme={form.theme}
              settings={form.settings}
              embedded
              startAt={tab === "editor" ? selectedIndex : 0}
            />
          </div>
        </DialogContent>
      </Dialog>

      <PublishDialog
        open={publishOpen}
        onOpenChange={(open) => {
          setPublishOpen(open);
          if (!open) setPublished(false);
        }}
        form={form}
        crm={crm}
        published={published}
        onPublish={doPublish}
      />
    </div>
  );
}

function pickSaved(form: FormRow) {
  return {
    title: form.title,
    slug: form.slug,
    fields: form.fields,
    theme: form.theme,
    settings: form.settings,
    pipeline_id: form.pipeline_id,
    stage_id: form.stage_id,
  };
}
