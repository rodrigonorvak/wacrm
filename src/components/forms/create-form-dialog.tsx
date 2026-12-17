"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { GitBranch, ListChecks, Loader2, Palette } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { createClient } from "@/lib/supabase/client";
import { RESERVED_FORM_SLUGS, slugify } from "@/lib/forms/slug";
import { DEFAULT_THEME, starterFields } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

const TUTORIAL = [
  {
    icon: ListChecks,
    title: "Monte as perguntas",
    text: "Adicione campos à esquerda e escreva cada pergunta no centro. Quem responde vê uma pergunta por vez.",
  },
  {
    icon: Palette,
    title: "Deixe com a sua cara",
    text: "Em Opções você troca cores, fonte, logotipo, fundo e bordas. Tudo aparece na hora na pré-visualização.",
  },
  {
    icon: GitBranch,
    title: "Ligue ao seu funil",
    text: "Ao publicar, escolha um funil novo ou um que já existe. Cada resposta vira um card, e os eventos da Meta saem pela coluna.",
  },
];

const MAX_TITLE = 60;

export function CreateFormDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { accountId } = useAuth();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setStep(0);
      setTitle("");
      setSaving(false);
    }
    onOpenChange(next);
  };

  const start = async () => {
    if (!accountId || saving) return;
    setSaving(true);
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    let base = slugify(title) || "formulario";
    if (base.length < 3 || RESERVED_FORM_SLUGS.has(base)) base = `${base}-form`.replace(/^-/, "");
    for (let attempt = 0; attempt < 8; attempt++) {
      const slug =
        attempt === 0 ? base : `${base.slice(0, 52)}-${Math.random().toString(36).slice(2, 6)}`;
      const { data, error } = await supabase
        .from("forms")
        .insert({
          account_id: accountId,
          created_by: session?.user.id ?? null,
          title: title.trim(),
          slug,
          fields: starterFields(),
          theme: DEFAULT_THEME,
          settings: { metaMode: "stage_events", showProgress: true },
        })
        .select("id")
        .single();
      if (data) {
        handleOpenChange(false);
        router.push(`/forms/${data.id}`);
        return;
      }
      if (error?.code !== "23505") {
        toast.error("Não foi possível criar o formulário");
        break;
      }
    }
    setSaving(false);
  };

  const tutorial = step > 0 ? TUTORIAL[step - 1] : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        {step === 0 ? (
          <form
            className="form-step-in"
            onSubmit={(event) => {
              event.preventDefault();
              if (title.trim()) setStep(1);
            }}
          >
            <DialogTitle className="pr-10">Qual o título do formulário?</DialogTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Ele vira o endereço público. Dá para mudar depois.
            </p>
            <Input
              autoFocus
              value={title}
              maxLength={MAX_TITLE}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ex.: Pesquisa de interesse"
              className="mt-5"
            />
            <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
              <span className="truncate">
                {title.trim() ? `crm.malybo.com.br/${slugify(title) || "…"}` : " "}
              </span>
              <span>
                {title.length}/{MAX_TITLE}
              </span>
            </div>
            <div className="mt-6 flex justify-end">
              <Button type="submit" size="lg" disabled={!title.trim()}>
                Próximo
              </Button>
            </div>
          </form>
        ) : (
          tutorial && (
            <div key={step} className="form-step-in">
              <DialogTitle className="pr-10">{tutorial.title}</DialogTitle>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{tutorial.text}</p>
              <div className="mt-6 flex items-center justify-between">
                <div className="flex gap-1.5">
                  {TUTORIAL.map((_, index) => (
                    <span
                      key={index}
                      className={cn(
                        "h-1.5 rounded-full transition-all",
                        index + 1 === step ? "w-5 bg-primary" : "w-1.5 bg-muted-foreground/30",
                      )}
                    />
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" size="lg" onClick={() => setStep(step - 1)} disabled={saving}>
                    Voltar
                  </Button>
                  {step < 3 ? (
                    <Button size="lg" onClick={() => setStep(step + 1)}>
                      Próximo
                    </Button>
                  ) : (
                    <Button size="lg" onClick={start} disabled={saving}>
                      {saving ? <Loader2 className="animate-spin" /> : null}
                      Iniciar meu formulário
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
