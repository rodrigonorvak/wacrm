"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, GitBranch, Loader2, PartyPopper, Plus, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AppSelect } from "@/components/ui/app-select";
import { Button, buttonVariants } from "@/components/ui/button";
import { publicFormUrl } from "@/lib/forms/url";
import { FIELD_META, answerFieldName, type FormCrmTarget, type FormField, type FormRow } from "@/lib/forms/types";
import { cn } from "@/lib/utils";
import { FieldTypeIcon } from "./field-type-menu";
import { stageEventLabel, type CrmStage, type CrmTargets } from "./use-crm-targets";
import { createClient } from "@/lib/supabase/client";

type Step = "funnel" | "mapping" | "done";

const TARGETS: { value: string; label: string }[] = [
  { value: "name", label: "Nome do contato" },
  { value: "email", label: "E-mail do contato" },
  { value: "phone", label: "Telefone (WhatsApp)" },
  { value: "company", label: "Empresa" },
  { value: "none", label: "Não salvar no lead" },
];

function fieldName(field: FormField) {
  return answerFieldName({ ...field, crmFieldName: undefined });
}

export function PublishDialog({
  open,
  onOpenChange,
  form,
  crm,
  published,
  onPublish,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: FormRow;
  crm: CrmTargets;
  published: boolean;
  onPublish: (patch: Partial<FormRow>) => Promise<boolean>;
}) {
  const firstPublish = form.status !== "published" || !form.pipeline_id;
  const [step, setStep] = useState<Step>("funnel");
  const [choice, setChoice] = useState<"new" | "existing" | "none">("new");
  const [pipelineId, setPipelineId] = useState<string | null>(form.pipeline_id);
  const [stageId, setStageId] = useState<string | null>(form.stage_id);
  const [fields, setFields] = useState<FormField[]>(form.fields);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const chosen = usePipelineInfo(pipelineId);

  useEffect(() => {
    if (!open) return;
    setFields(form.fields);
    setPipelineId(form.pipeline_id);
    setStageId(form.stage_id);
    setChoice(form.pipeline_id ? "existing" : crm.pipelines.length ? "new" : "new");
    setStep(firstPublish ? "funnel" : "mapping");
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (published) setStep("done");
  }, [published]);

  const answerable = fields.filter((f) => FIELD_META[f.type].answers && f.type !== "terms");
  const targetOf = (f: FormField) => f.crmTarget ?? "custom";
  const hasContact = answerable.some((f) => ["phone", "email"].includes(targetOf(f)));
  const url = publicFormUrl(form.slug);

  const continueFromFunnel = async () => {
    if (choice === "none") {
      setPipelineId(null);
      setStageId(null);
      setStep("mapping");
      return;
    }
    if (choice === "new") {
      setBusy(true);
      const created = await crm.createPipeline(form.title);
      setBusy(false);
      if (!created) {
        toast.error("Não foi possível criar o funil");
        return;
      }
      setPipelineId(created.pipeline.id);
      setStageId(created.stages[0]?.id ?? null);
      setChoice("existing");
      toast.success(`Funil “${created.pipeline.name}” criado com as colunas padrão`);
    } else if (!pipelineId) {
      toast.error("Escolha um funil");
      return;
    }
    setStep("mapping");
  };

  const publish = async () => {
    setBusy(true);
    await onPublish({ fields, pipeline_id: pipelineId, stage_id: stageId });
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] gap-0 overflow-hidden p-0 sm:max-w-xl">
        {step === "funnel" && (
          <div key="funnel" className="form-step-in flex max-h-[90dvh] flex-col">
            <div className="border-b border-border px-6 py-5">
              <p className="text-xs font-semibold tracking-wide text-primary uppercase">Publicar · 1/2</p>
              <DialogTitle className="mt-1 text-lg font-semibold">Para onde vão os leads?</DialogTitle>
              <p className="text-sm text-muted-foreground">Cada resposta vira um contato e um card no funil.</p>
            </div>
            <div className="space-y-2.5 overflow-y-auto px-6 py-5">
              <ChoiceCard active={choice === "new"} onClick={() => setChoice("new")} icon={<Plus className="size-4" />} title="Criar um funil novo">
                Funil “{form.title}” com as colunas: Novo Lead, Parou de responder, Prospecção iniciada, Reunião, Contrato a ser assinado, Contrato pago e Sem
                interesse.
              </ChoiceCard>
              <ChoiceCard
                active={choice === "existing"}
                onClick={() => setChoice("existing")}
                icon={<GitBranch className="size-4" />}
                title="Usar um funil que já existe"
                disabled={!crm.pipelines.length}
              >
                {crm.pipelines.length ? "Escolha o funil e a coluna onde o card nasce." : "Você ainda não tem funis."}
              </ChoiceCard>
              {choice === "existing" && crm.pipelines.length > 0 && (
                <div className="form-field-enter space-y-3 rounded-xl border border-border p-3">
                  <AppSelect
                    value={pipelineId ?? ""}
                    onChange={(value) => {
                      setPipelineId(value || null);
                      setStageId(null);
                    }}
                    placeholder="Escolha o funil"
                  >
                    {crm.pipelines.map((pipeline) => (
                      <option key={pipeline.id} value={pipeline.id}>
                        {pipeline.name}
                      </option>
                    ))}
                  </AppSelect>
                  {pipelineId && <StagePicker stages={chosen.stages} stageId={stageId} onChange={setStageId} />}
                </div>
              )}
              <button
                type="button"
                onClick={() => setChoice("none")}
                className={cn("text-xs underline-offset-4 hover:underline", choice === "none" ? "text-primary" : "text-muted-foreground")}
              >
                {choice === "none" ? "✓ " : ""}Só guardar as respostas, sem criar card
              </button>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-6 py-3">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={continueFromFunnel} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                Continuar
                <ArrowRight />
              </Button>
            </div>
          </div>
        )}

        {step === "mapping" && (
          <div key="mapping" className="form-step-in flex max-h-[90dvh] flex-col">
            <div className="border-b border-border px-6 py-5">
              <p className="text-xs font-semibold tracking-wide text-primary uppercase">{firstPublish ? "Publicar · 2/2" : "Publicar alterações"}</p>
              <DialogTitle className="mt-1 text-lg font-semibold">Ligar respostas aos campos do lead</DialogTitle>
              <p className="text-sm text-muted-foreground">Escolha onde cada resposta aparece no lead. Campos novos são criados sozinhos.</p>
            </div>
            <div className="space-y-2 overflow-y-auto px-6 py-4">
              {answerable.map((field) => {
                const target = targetOf(field);
                const value = target === "custom" ? `custom:${field.crmFieldName ?? ""}` : target;
                const name = fieldName(field);
                const exists = crm.customFields.includes(name);
                return (
                  <div key={field.id} className="grid items-center gap-2 rounded-xl border border-border px-3 py-2 sm:grid-cols-[1fr_220px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <FieldTypeIcon type={field.type} />
                      <span className="truncate text-sm text-foreground">{field.title.replace(/@\[[a-z0-9]+\]/g, "@") || FIELD_META[field.type].label}</span>
                    </div>
                    <AppSelect
                      value={value}
                      onChange={(next) =>
                        setFields((current) =>
                          current.map((f) =>
                            f.id !== field.id
                              ? f
                              : next.startsWith("custom:")
                                ? { ...f, crmTarget: "custom", crmFieldName: next.slice(7) || undefined }
                                : { ...f, crmTarget: next as FormCrmTarget, crmFieldName: undefined },
                          ),
                        )
                      }
                    >
                      {TARGETS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                      <optgroup label="Campos do lead">
                        <option value="custom:">{exists ? `Campo “${name}”` : `Novo campo “${name}”`}</option>
                        {crm.customFields
                          .filter((n) => n !== name)
                          .map((n) => (
                            <option key={n} value={`custom:${n}`}>
                              {n}
                            </option>
                          ))}
                      </optgroup>
                    </AppSelect>
                  </div>
                );
              })}
              {!answerable.length && <p className="text-sm text-muted-foreground">Este formulário não tem perguntas para responder.</p>}
              {pipelineId && !hasContact && (
                <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
                  Nenhuma pergunta está ligada a Telefone ou E-mail. O card é criado, mas sem um jeito de falar com a pessoa e sem evento para a Meta.
                </p>
              )}
              {pipelineId && <MetaSummary info={chosen} stageId={stageId} form={form} />}
            </div>
            <div className="flex justify-between gap-2 border-t border-border px-6 py-3">
              {firstPublish ? (
                <Button variant="ghost" onClick={() => setStep("funnel")}>
                  <ArrowLeft />
                  Voltar
                </Button>
              ) : (
                <Button variant="ghost" onClick={() => setStep("funnel")}>
                  Trocar funil
                </Button>
              )}
              <Button onClick={publish} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Rocket />}
                Publicar
              </Button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div key="done" className="form-step-in px-6 py-8 text-center">
            <span className="form-plane mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600">
              <PartyPopper className="size-7" />
            </span>
            <DialogTitle className="mt-4 text-xl font-semibold">Formulário publicado!</DialogTitle>
            <p className="mt-1 text-sm text-muted-foreground">Compartilhe o link. As respostas entram no funil na hora.</p>
            <div className="mt-5 flex items-center gap-2 rounded-xl border border-border bg-muted/50 p-1.5 pl-3 text-left">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{url}</span>
              <Button
                size="lg"
                onClick={async () => {
                  await navigator.clipboard.writeText(url).catch(() => undefined);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check /> : <Copy />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
            <div className="mt-4 flex justify-center gap-2">
              <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "lg" })}>
                <ExternalLink />
                Abrir formulário
              </a>
              <Button variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChoiceCard({
  active,
  onClick,
  icon,
  title,
  children,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:opacity-50",
        active ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
      )}
    >
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
        {icon}
      </span>
      <span>
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{children}</span>
      </span>
    </button>
  );
}

type PipelineInfo = { stages: CrmStage[]; metaConnected: boolean };

/** Columns and Meta status of the funnel picked in the dialog. */
function usePipelineInfo(pipelineId: string | null): PipelineInfo {
  const [info, setInfo] = useState<(PipelineInfo & { id: string }) | null>(null);
  useEffect(() => {
    if (!pipelineId) return;
    let alive = true;
    const supabase = createClient();
    Promise.all([
      supabase.from("pipeline_stages").select("id, name, color, stage_type, position").eq("pipeline_id", pipelineId).order("position"),
      supabase.from("meta_integrations").select("id").eq("pipeline_id", pipelineId).eq("is_active", true).limit(1),
    ]).then(([stages, meta]) => {
      if (alive) setInfo({ id: pipelineId, stages: (stages.data ?? []) as CrmStage[], metaConnected: (meta.data ?? []).length > 0 });
    });
    return () => {
      alive = false;
    };
  }, [pipelineId]);
  return info && info.id === pipelineId ? info : { stages: [], metaConnected: false };
}

function StagePicker({ stages, stageId, onChange }: { stages: CrmStage[]; stageId: string | null; onChange: (id: string) => void }) {
  const current = stageId ?? stages[0]?.id;
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Coluna onde o card nasce</p>
      <div className="flex flex-wrap gap-1.5">
        {stages.map((stage) => {
          const event = stageEventLabel(stage);
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => onChange(stage.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                current === stage.id ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:bg-muted",
              )}
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: stage.color }} />
              {stage.name}
              {event && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">{event}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MetaSummary({ info, stageId, form }: { info: PipelineInfo; stageId: string | null; form: FormRow }) {
  const mode = form.settings?.metaMode ?? "stage_events";
  if (mode === "none") return null;
  const usesStage = mode === "stage_events" || mode === "both";
  const stage = info.stages.find((s) => s.id === stageId) ?? info.stages[0];
  const event = stageEventLabel(stage);
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
      {usesStage &&
        (info.metaConnected && event
          ? `Meta: o evento ${event} sai pela API de Conversões quando o card entra em “${stage?.name}”.`
          : info.metaConnected
            ? "Meta: a coluna escolhida não tem evento."
            : "Meta: o funil ainda não tem a Integração Meta (Configurações → Integração Meta).")}
      {(mode === "pixel" || mode === "both") && (form.settings.pixelId ? ` Pixel ${form.settings.pixelId} instalado no formulário.` : " Informe o ID do Pixel em Opções.")}
    </div>
  );
}
