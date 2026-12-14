"use client";

import { useState } from "react";
import { Check, Code2, Copy, ExternalLink, MessageCircle, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { publicFormUrl } from "@/lib/forms/url";
import type { FormRow } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

function CopyBox({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-foreground">{label}</p>
      <div className="flex items-stretch gap-2">
        <div className={cn("min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm break-all", mono && "font-mono text-xs")}>{value}</div>
        <Button
          variant="outline"
          className="h-auto"
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => undefined);
            setCopied(true);
            toast.success("Copiado");
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check /> : <Copy />}
          Copiar
        </Button>
      </div>
    </div>
  );
}

export function ShareTab({ form, onGoToEditor, onPublish }: { form: FormRow; onGoToEditor: () => void; onPublish: () => void }) {
  const [mode, setMode] = useState<"link" | "embed">("link");
  const url = publicFormUrl(form.slug);
  const embedUrl = url.replace(`/${form.slug}`, `/f/${form.slug}`);
  const iframe = `<iframe src="${embedUrl}" style="width:100%;height:600px;border:0;border-radius:12px" allow="clipboard-write" title="${form.title.replace(/"/g, "&quot;")}"></iframe>`;
  const fullPage = `<iframe src="${embedUrl}" style="position:fixed;inset:0;width:100%;height:100%;border:0" title="${form.title.replace(/"/g, "&quot;")}"></iframe>`;
  const hasDraft = form.status === "published" && JSON.stringify(form.fields) !== JSON.stringify(form.published_fields);

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-full shrink-0 space-y-4 overflow-y-auto border-r border-border bg-card/50 p-5 md:w-96">
        {form.status !== "published" ? (
          <div className="rounded-xl bg-primary/8 p-4 text-sm text-foreground">
            <p className="font-semibold">Este formulário ainda não foi publicado.</p>
            <p className="mt-1 text-muted-foreground">Para compartilhar, publique primeiro.</p>
            <div className="mt-3 flex gap-2">
              <Button onClick={onPublish}>
                <Rocket />
                Publicar
              </Button>
              <Button variant="outline" onClick={onGoToEditor}>
                Ir para o editor
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-1 rounded-full bg-muted p-1">
              {(
                [
                  ["link", "Link para divulgar"],
                  ["embed", "Incorporar"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={cn(
                    "flex-1 rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                    mode === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {hasDraft && (
              <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700">
                Existe um rascunho não publicado. O link mostra a última versão publicada.
              </p>
            )}
            {mode === "link" ? (
              <div className="form-field-enter space-y-4">
                <CopyBox label="Link do formulário" value={url} />
                <div className="flex flex-wrap gap-2">
                  <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
                    <ExternalLink />
                    Abrir
                  </a>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`${form.settings.shareTitle || form.title}: ${url}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: "outline" })}
                  >
                    <MessageCircle />
                    Enviar no WhatsApp
                  </a>
                </div>
                <p className="text-xs text-muted-foreground">
                  Use nos anúncios com UTMs, por exemplo: {url}?utm_source=meta&amp;utm_campaign=sua-campanha
                </p>
              </div>
            ) : (
              <div className="form-field-enter space-y-4">
                <CopyBox label="Dentro da página (bloco)" value={iframe} mono />
                <CopyBox label="Página inteira" value={fullPage} mono />
                <p className="flex items-start gap-2 text-xs text-muted-foreground">
                  <Code2 className="mt-0.5 size-3.5 shrink-0" />
                  Cole o código no HTML do seu site (Elementor: widget HTML). As respostas entram no funil do mesmo jeito.
                </p>
              </div>
            )}
          </>
        )}
      </aside>
      <section className="hidden flex-1 items-center justify-center bg-muted/40 p-8 md:flex">
        <div className="w-full max-w-md">
          <p className="mb-3 text-center text-sm text-muted-foreground">Exemplo de como ficará no seu site</p>
          <div className="space-y-2 rounded-2xl bg-card p-5 shadow-lg">
            <div className="h-2 w-2/3 rounded bg-muted" />
            <div className="h-2 w-full rounded bg-muted" />
            <div className="h-2 w-5/6 rounded bg-muted" />
            {form.status === "published" ? (
              <div className="my-3 h-56 overflow-hidden rounded-xl border border-border">
                <iframe src={embedUrl} className="h-[200%] w-[200%] origin-top-left scale-50" title="Pré-visualização" />
              </div>
            ) : (
              <div className="my-3 flex h-40 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
                Seu formulário aqui
              </div>
            )}
            <div className="h-2 w-full rounded bg-muted" />
            <div className="h-2 w-1/2 rounded bg-muted" />
          </div>
        </div>
      </section>
    </div>
  );
}
