"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { BarChart3, Loader2, Plus, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { AppSelect } from "@/components/ui/app-select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { getCachedForms, setCachedForms } from "@/lib/forms/forms-cache";
import { slugProblem, slugify } from "@/lib/forms/slug";
import {
  DEFAULT_THEME,
  FIELD_META,
  FORM_FONTS,
  resolveTheme,
  type FormMetaMode,
  type FormRow,
  type FormSettings,
  type FormTheme,
} from "@/lib/forms/types";
import { cn } from "@/lib/utils";
import { stageEventLabel, type CrmTargets } from "./use-crm-targets";
import { uploadFormImage } from "./upload";

const PRESETS: { name: string; theme: Partial<FormTheme> }[] = [
  { name: "Malybo", theme: { buttonColor: "#e10073", questionColor: "#1f2937", answerColor: "#e10073", backgroundColor: "#ffffff" } },
  { name: "Oceano", theme: { buttonColor: "#2979ff", questionColor: "#263238", answerColor: "#2979ff", backgroundColor: "#ffffff" } },
  { name: "Noite", theme: { buttonColor: "#f59e0b", questionColor: "#f8fafc", answerColor: "#fbbf24", backgroundColor: "#0f172a" } },
  { name: "Floresta", theme: { buttonColor: "#15803d", questionColor: "#14532d", answerColor: "#15803d", backgroundColor: "#f0fdf4" } },
  { name: "Areia", theme: { buttonColor: "#9a3412", questionColor: "#431407", answerColor: "#c2410c", backgroundColor: "#fff7ed" } },
  { name: "Lavanda", theme: { buttonColor: "#7c3aed", questionColor: "#2e1065", answerColor: "#7c3aed", backgroundColor: "#f5f3ff" } },
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border py-7 last:border-0">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[200px_1fr] sm:items-center">
      <div>
        <p className="text-sm font-medium text-foreground">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const inputClass =
  "h-11 w-full rounded-2xl border border-transparent bg-field px-4 text-sm outline-none transition-colors focus:border-primary/60 focus:bg-field-focus";

function ColorInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  return (
    <div className="flex max-w-56 items-center gap-2">
      <label className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border shadow-inner" style={{ backgroundColor: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value);
        }}
        className={cn(inputClass, "font-mono uppercase")}
      />
    </div>
  );
}

function ImageInput({
  value,
  onChange,
  accountId,
  formId,
}: {
  value?: string;
  onChange: (value: string | undefined) => void;
  accountId: string;
  formId: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  return (
    <div className="flex items-center gap-3">
      {value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="size-12 rounded-lg border border-border object-cover" />
      )}
      <Button variant="outline" onClick={() => ref.current?.click()} disabled={uploading}>
        {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
        {value ? "Trocar arquivo" : "Selecione um arquivo"}
      </Button>
      {value && (
        <Button variant="ghost" onClick={() => onChange(undefined)}>
          <X />
          Remover
        </Button>
      )}
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setUploading(true);
          const url = await uploadFormImage(accountId, formId, file);
          setUploading(false);
          if (url) onChange(url);
        }}
      />
    </div>
  );
}

const META_MODES: { id: FormMetaMode; title: string; text: string }[] = [
  {
    id: "stage_events",
    title: "Eventos da coluna (recomendado)",
    text: "O card entra na coluna e o CRM envia o evento dela para a Meta pela API de Conversões. Nada para instalar.",
  },
  { id: "pixel", title: "Pixel no formulário", text: "Instala o seu Pixel na página e dispara Lead quando a pessoa envia." },
  { id: "both", title: "Pixel + eventos da coluna", text: "Os dois juntos, com o mesmo ID de evento para a Meta não contar duas vezes." },
  { id: "none", title: "Não enviar para a Meta", text: "O lead entra no funil sem eventos." },
];

export function OptionsTab({
  form,
  update,
  crm,
}: {
  form: FormRow;
  update: (patch: Partial<FormRow>) => void;
  crm: CrmTargets;
}) {
  const router = useRouter();
  const { accountId } = useAuth();
  const theme = resolveTheme(form.theme);
  const settings = form.settings ?? {};
  const [slug, setSlug] = useState(form.slug);
  const [creatingPipeline, setCreatingPipeline] = useState(false);
  const problem = slugProblem(slug);
  const setTheme = (patch: Partial<FormTheme>) => update({ theme: { ...theme, ...patch } });
  const setSettings = (patch: Partial<FormSettings>) => update({ settings: { ...settings, ...patch } });
  const metaMode = settings.metaMode ?? "stage_events";
  const entryStage = crm.stages.find((s) => s.id === form.stage_id) ?? crm.stages[0];
  const answerable = form.fields.filter((f) => FIELD_META[f.type].answers && f.type !== "terms");

  const createPipeline = async () => {
    setCreatingPipeline(true);
    const created = await crm.createPipeline(form.title);
    setCreatingPipeline(false);
    if (!created) {
      toast.error("Não foi possível criar o funil");
      return;
    }
    update({ pipeline_id: created.pipeline.id, stage_id: created.stages[0]?.id ?? null });
    toast.success(`Funil “${created.pipeline.name}” criado`);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-16 sm:px-8">
        <Section title="Configurações">
          <Row label="Título do formulário">
            <input value={form.title} maxLength={60} onChange={(e) => update({ title: e.target.value })} className={inputClass} />
            <p className="mt-1 text-right text-xs text-muted-foreground">{form.title.length}/60</p>
          </Row>
          <Row label="Endereço" hint="Onde o formulário fica no ar">
            <div className="flex items-center overflow-hidden rounded-lg border border-border bg-background focus-within:border-primary/50">
              <span className="shrink-0 border-r border-border bg-muted px-3 py-2 text-sm text-muted-foreground">crm.malybo.com.br/</span>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60))}
                onBlur={() => {
                  const clean = slugify(slug);
                  setSlug(clean);
                  if (!slugProblem(clean) && clean !== form.slug) update({ slug: clean });
                }}
                className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
              />
            </div>
            {problem ? (
              <p className="mt-1 text-xs text-destructive">{problem}</p>
            ) : form.status === "published" && slug !== form.slug ? (
              <p className="mt-1 text-xs text-amber-600">O link antigo deixa de funcionar.</p>
            ) : null}
          </Row>
        </Section>

        <Section title="Funil e Meta" description="Para onde vão os leads e como a Meta fica sabendo.">
          <Row label="Funil">
            <div className="flex flex-wrap gap-2">
              <AppSelect
                value={form.pipeline_id ?? ""}
                onChange={(value) => {
                  update({ pipeline_id: value || null, stage_id: null });
                }}
                placeholder="Escolha um funil"
                className="min-w-56 flex-1"
              >
                <option value="">Não criar card (só guardar respostas)</option>
                {crm.pipelines.map((pipeline) => (
                  <option key={pipeline.id} value={pipeline.id}>
                    {pipeline.name}
                  </option>
                ))}
              </AppSelect>
              <Button variant="outline" onClick={createPipeline} disabled={creatingPipeline}>
                {creatingPipeline ? <Loader2 className="animate-spin" /> : <Plus />}
                Criar funil novo
              </Button>
            </div>
          </Row>
          {form.pipeline_id && (
            <Row label="Coluna de entrada" hint="Onde o card nasce">
              <div className="flex flex-wrap gap-1.5">
                {crm.stages.map((stage) => {
                  const active = (form.stage_id ?? crm.stages[0]?.id) === stage.id;
                  const event = stageEventLabel(stage);
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => update({ stage_id: stage.id })}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
                        active ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:bg-muted",
                      )}
                    >
                      <span className="size-2 rounded-full" style={{ backgroundColor: stage.color }} />
                      {stage.name}
                      {event && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">{event}</span>}
                    </button>
                  );
                })}
              </div>
            </Row>
          )}
          <Row label="Eventos da Meta">
            <div className="grid gap-2">
              {META_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setSettings({ metaMode: mode.id })}
                  className={cn(
                    "rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                    metaMode === mode.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/60",
                  )}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <span className={cn("size-3.5 rounded-full border-2", metaMode === mode.id ? "border-primary bg-primary" : "border-muted-foreground/40")} />
                    {mode.title}
                  </span>
                  <span className="mt-0.5 block pl-5.5 text-xs text-muted-foreground">{mode.text}</span>
                </button>
              ))}
            </div>
            {(metaMode === "stage_events" || metaMode === "both") && form.pipeline_id && (
              <p
                className={cn(
                  "mt-2 rounded-lg px-3 py-2 text-xs",
                  crm.metaConnected ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700",
                )}
              >
                {crm.metaConnected
                  ? stageEventLabel(entryStage)
                    ? `Integração Meta ativa neste funil: o evento ${stageEventLabel(entryStage)} sai quando o card entra em “${entryStage?.name}”.`
                    : `Integração Meta ativa, mas a coluna “${entryStage?.name ?? ""}” não tem evento. Escolha uma coluna com evento (ex.: Novo Lead).`
                  : "Este funil ainda não tem a Integração Meta. Conecte em Configurações → Integração Meta para os eventos da coluna saírem."}
              </p>
            )}
            {(metaMode === "pixel" || metaMode === "both") && (
              <div className="mt-2">
                <input
                  value={settings.pixelId ?? ""}
                  onChange={(e) => setSettings({ pixelId: e.target.value.replace(/\D/g, "") || undefined })}
                  placeholder="ID do Pixel (só números)"
                  inputMode="numeric"
                  className={inputClass}
                />
              </div>
            )}
          </Row>
        </Section>

        <Section title="Personalizar estilo" description="Adicione o seu logotipo e cores personalizadas.">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => setTheme(preset.theme)}
                className="group flex items-center gap-2 rounded-full border border-border py-1 pr-3 pl-1 text-xs font-medium transition-colors hover:bg-muted"
              >
                <span className="flex size-6 items-center justify-center rounded-full border border-black/10" style={{ backgroundColor: preset.theme.backgroundColor }}>
                  <span className="size-3 rounded-full" style={{ backgroundColor: preset.theme.buttonColor }} />
                </span>
                {preset.name}
              </button>
            ))}
          </div>
          <Row label="Cor do botão">
            <ColorInput value={theme.buttonColor} onChange={(buttonColor) => setTheme({ buttonColor })} />
          </Row>
          <Row label="Cor da pergunta">
            <ColorInput value={theme.questionColor} onChange={(questionColor) => setTheme({ questionColor })} />
          </Row>
          <Row label="Cor da resposta">
            <ColorInput value={theme.answerColor} onChange={(answerColor) => setTheme({ answerColor })} />
          </Row>
          <Row label="Cor de fundo">
            <ColorInput value={theme.backgroundColor} onChange={(backgroundColor) => setTheme({ backgroundColor })} />
          </Row>
          <Row label="Imagem de fundo" hint="Cuidado com o contraste">
            <ImageInput value={theme.backgroundImage} onChange={(backgroundImage) => setTheme({ backgroundImage })} accountId={form.account_id} formId={form.id} />
          </Row>
          <Row label="Logotipo" hint="Aparece no topo. O ideal é uma imagem quadrada.">
            <ImageInput value={theme.logoUrl} onChange={(logoUrl) => setTheme({ logoUrl })} accountId={form.account_id} formId={form.id} />
          </Row>
          <Row label="Fonte">
            <AppSelect value={theme.font} onChange={(font) => setTheme({ font })} className="max-w-56">
              {FORM_FONTS.map((font) => (
                <option key={font} value={font}>
                  {font}
                </option>
              ))}
            </AppSelect>
          </Row>
          <Row label="Bordas" hint="Mais redondas ou quadradas?">
            <div className="flex items-center gap-4">
              <input
                type="range"
                min={0}
                max={24}
                value={theme.radius}
                onChange={(e) => setTheme({ radius: Number(e.target.value) })}
                className="w-40 accent-primary"
              />
              <span
                className="px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: theme.buttonColor, color: "#fff", borderRadius: theme.radius }}
              >
                Botão de exemplo
              </span>
            </div>
          </Row>
          <Row label="Idioma do formulário">
            <AppSelect value={theme.language} onChange={(language) => setTheme({ language: language as FormTheme["language"] })} className="max-w-56">
              <option value="pt-BR">Português</option>
              <option value="en">Inglês</option>
              <option value="es">Espanhol</option>
            </AppSelect>
          </Row>
          <Row label="Barra de progresso">
            <Switch checked={settings.showProgress !== false} onCheckedChange={(showProgress) => setSettings({ showProgress })} />
          </Row>
          <Row label="Remover a marca Malybo" hint="Não exibe “Feito com Malybo CRM”">
            <Switch checked={!!settings.hideBranding} onCheckedChange={(hideBranding) => setSettings({ hideBranding })} />
          </Row>
          <button type="button" onClick={() => update({ theme: DEFAULT_THEME })} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
            Voltar ao estilo padrão
          </button>
        </Section>

        <Section title="Compartilhamento" description="Título, descrição e imagem exibidos ao compartilhar o link (WhatsApp, redes).">
          <Row label="Título">
            <input value={settings.shareTitle ?? ""} onChange={(e) => setSettings({ shareTitle: e.target.value || undefined })} placeholder={form.title} className={inputClass} />
          </Row>
          <Row label="Descrição">
            <input value={settings.shareDescription ?? ""} onChange={(e) => setSettings({ shareDescription: e.target.value || undefined })} placeholder="Leva menos de 1 minuto" className={inputClass} />
          </Row>
          <Row label="Imagem">
            <ImageInput value={settings.shareImage} onChange={(shareImage) => setSettings({ shareImage })} accountId={form.account_id} formId={form.id} />
          </Row>
        </Section>

        <Section title="Notificações" description="Seja avisado de novos preenchimentos.">
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
            Cada resposta vira um card no funil e dispara as automações de “card entrou na coluna”. Use Marketing → Automações para avisar a equipe
            ou mandar a primeira mensagem no WhatsApp.
          </p>
        </Section>

        <Section title="Rastreio de UTMs e IDs">
          <p className="flex items-start gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
            <BarChart3 className="mt-0.5 size-4 shrink-0" />
            Salvamos sozinhos utm_source, utm_medium, utm_campaign, utm_term, utm_content, gclid e fbclid do link, junto com os sinais da Meta
            (fbc e fbp), no lead.
          </p>
        </Section>

        <Section title="Limites de envio e acesso">
          <Row label="Limitar envio duplicado" hint="Um campo que só pode ser preenchido uma vez por pessoa">
            <AppSelect value={settings.uniqueFieldId ?? ""} onChange={(value) => setSettings({ uniqueFieldId: value || undefined })} className="max-w-72">
              <option value="">Sem limite</option>
              {answerable.map((field) => (
                <option key={field.id} value={field.id}>
                  {field.title.replace(/@\[[a-z0-9]+\]/g, "@").trim() || FIELD_META[field.type].label}
                </option>
              ))}
            </AppSelect>
          </Row>
          <Row label="Bloquear novos envios" hint="Fecha o formulário para novas respostas">
            <Switch checked={!!settings.closed} onCheckedChange={(closed) => setSettings({ closed })} />
          </Row>
          {settings.closed && (
            <Row label="Mensagem para quem abrir">
              <input
                value={settings.closedMessage ?? ""}
                onChange={(e) => setSettings({ closedMessage: e.target.value || undefined })}
                placeholder="Este formulário não está recebendo respostas no momento."
                className={inputClass}
              />
            </Row>
          )}
        </Section>

        <Section title="Zona perigosa" description="Atenção, as ações abaixo não podem ser revertidas.">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              onClick={async () => {
                const ok = await confirmAction({
                  title: "Excluir todas as respostas?",
                  description: "As respostas deste formulário serão apagadas. Os contatos e cards que já entraram no funil continuam lá.",
                  confirmLabel: "Excluir respostas",
                });
                if (!ok) return;
                const supabase = createClient();
                const { error } = await supabase.from("form_responses").delete().eq("form_id", form.id);
                if (error) {
                  toast.error("Só administradores podem excluir respostas");
                  return;
                }
                await supabase.from("forms").update({ response_count: 0 }).eq("id", form.id);
                update({ response_count: 0 });
                toast.success("Respostas excluídas");
              }}
            >
              Excluir respostas
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                const ok = await confirmAction({
                  title: "Excluir formulário?",
                  description: `“${form.title}” sai do ar e as respostas são apagadas. Os leads que já entraram no funil continuam lá.`,
                  confirmLabel: "Excluir formulário",
                });
                if (!ok) return;
                const { error } = await createClient().from("forms").delete().eq("id", form.id);
                if (error) {
                  toast.error("Não foi possível excluir");
                  return;
                }
                if (accountId) {
                  const cached = getCachedForms(accountId);
                  if (cached) setCachedForms(accountId, cached.filter((item) => item.id !== form.id));
                }
                toast.success("Formulário excluído");
                router.push("/forms");
              }}
            >
              Excluir formulário
            </Button>
          </div>
        </Section>
      </div>
    </div>
  );
}
