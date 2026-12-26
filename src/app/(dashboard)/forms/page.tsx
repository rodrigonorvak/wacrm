"use client";

import { PageBar } from "@/components/layout/page-bar";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Copy, ExternalLink, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { CreateFormDialog } from "@/components/forms/create-form-dialog";
import { fetchForms, getCachedForms, setCachedForms, type FormListItem } from "@/lib/forms/forms-cache";
import { createClient } from "@/lib/supabase/client";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { resolveTheme } from "@/lib/forms/types";
import { publicFormUrl } from "@/lib/forms/url";

function responsesLabel(count: number) {
  if (count === 0) return "Nenhuma resposta";
  return count === 1 ? "1 resposta" : `${count.toLocaleString("pt-BR")} respostas`;
}

/** Mini picture of the form with its own colors, logo and button. */
function FormThumb({ form }: { form: FormListItem }) {
  const theme = resolveTheme(form.theme);
  return (
    <div
      className="relative flex h-[78px] w-[140px] shrink-0 flex-col justify-center gap-1.5 overflow-hidden rounded-2xl px-3 max-sm:hidden"
      style={{
        backgroundColor: theme.backgroundColor,
        backgroundImage: theme.backgroundImage ? `url("${theme.backgroundImage}")` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.06)",
      }}
    >
      {theme.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={theme.logoUrl} alt="" className="absolute top-1.5 left-2 h-3 w-auto max-w-10 object-contain" />
      )}
      <span className="h-1.5 w-4/5 rounded-full" style={{ backgroundColor: theme.questionColor, opacity: 0.8 }} />
      <span className="h-1 w-3/5 rounded-full" style={{ backgroundColor: theme.answerColor, opacity: 0.45 }} />
      <span className="mt-1 h-2.5 w-9" style={{ backgroundColor: theme.buttonColor, borderRadius: Math.min(theme.radius, 6) }} />
    </div>
  );
}

export default function FormsPage() {
  const { accountId } = useAuth();
  const router = useRouter();
  const [forms, setForms] = useState<FormListItem[] | null>(() =>
    accountId ? getCachedForms(accountId) : null,
  );
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchForms(accountId)
      .then((rows) => alive && setForms(rows))
      .catch(() => alive && setForms((current) => current ?? []));
    return () => {
      alive = false;
    };
  }, [accountId]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (forms ?? []).filter((form) => !term || form.title.toLowerCase().includes(term));
  }, [forms, search]);

  const copyLink = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(publicFormUrl(slug));
      toast.success("Link copiado");
    } catch {
      toast.error("Não foi possível copiar o link");
    }
  };

  const deleteForm = async (form: FormListItem) => {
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
    setForms((current) => {
      const next = (current ?? []).filter((item) => item.id !== form.id);
      if (accountId) setCachedForms(accountId, next);
      return next;
    });
    toast.success("Formulário excluído");
  };

  return (
    <div className="mx-auto w-full max-w-[868px] pb-16">
      <PageBar className="flex-nowrap">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full bg-card px-4 focus-within:ring-1 focus-within:ring-primary lg:h-9 lg:w-64 lg:flex-none lg:bg-muted">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar"
            aria-label="Buscar formulário"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground max-lg:text-base"
          />
        </label>
        <Button className="shrink-0 max-lg:h-11 max-lg:px-5" onClick={() => setCreating(true)}>
          <Plus />
          Novo formulário
        </Button>
      </PageBar>

      <div className="max-lg:mt-6">
        {forms === null ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="flex items-center gap-4 rounded-3xl bg-card p-4">
                <div className="h-[78px] w-[140px] animate-pulse rounded-2xl bg-muted" />
                <div className="space-y-2">
                  <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-24 animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : forms.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <h2 className="text-lg font-semibold text-foreground">Crie seu primeiro formulário</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Uma pergunta por vez, com a cara da sua marca. Cada resposta vira um lead no funil que você escolher.
            </p>
            <Button size="lg" className="mt-6" onClick={() => setCreating(true)}>
              <Plus />
              Novo formulário
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {visible.map((form) => (
                <div
                  key={form.id}
                  onPointerEnter={() => router.prefetch(`/forms/${form.id}`)}
                  className="group relative flex items-center gap-4 rounded-3xl bg-card p-4 transition-shadow hover:shadow-md"
                >
                  <Link href={`/forms/${form.id}`} className="absolute inset-0 rounded-3xl" aria-label={`Abrir ${form.title}`} />
                  <FormThumb form={form} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="truncate font-semibold text-foreground">{form.title}</span>
                      {form.status !== "published" && (
                        <span className="shrink-0 text-sm text-muted-foreground">
                          Rascunho
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{responsesLabel(form.response_count)}</p>
                  </div>
                  <div className="relative z-10 flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 max-lg:opacity-100">
                    {form.status === "published" && (
                      <>
                      <button
                        type="button"
                        aria-label="Copiar link"
                        onClick={() => copyLink(form.slug)}
                        className="flex size-9 items-center justify-center rounded-full text-muted-foreground max-lg:size-10 hover:bg-muted hover:text-foreground"
                      >
                        <Copy className="size-4" />
                      </button>
                      <a
                        href={publicFormUrl(form.slug)}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Abrir formulário"
                        className="flex size-9 items-center justify-center rounded-full text-muted-foreground max-lg:size-10 hover:bg-muted hover:text-foreground"
                      >
                        <ExternalLink className="size-4" />
                      </a>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label="Excluir formulário"
                      title="Excluir"
                      onClick={() => void deleteForm(form)}
                      className="flex size-9 items-center justify-center rounded-full text-muted-foreground max-lg:size-10 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {visible.length === 0 && (
              <p className="py-10 text-center text-sm text-muted-foreground">Nenhum formulário com esse nome.</p>
            )}
          </>
        )}
      </div>

      <CreateFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
