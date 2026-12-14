"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Copy, ExternalLink, MessageSquareText, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { Button, buttonVariants } from "@/components/ui/button";
import { CreateFormDialog } from "@/components/forms/create-form-dialog";
import { fetchForms, getCachedForms, type FormListItem } from "@/lib/forms/forms-cache";
import { publicFormUrl } from "@/lib/forms/url";
import { cn } from "@/lib/utils";

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `há ${days} ${days === 1 ? "dia" : "dias"}`;
  return new Date(iso).toLocaleDateString("pt-BR");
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Formulários</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {forms === null
              ? "Carregando seus formulários…"
              : `Exibindo ${visible.length} ${visible.length === 1 ? "formulário" : "formulários"} do total de ${forms.length}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar formulário"
              className="h-9 w-56 rounded-full border border-border bg-card pr-3 pl-9 text-sm outline-none focus:border-primary/50 focus:ring-3 focus:ring-primary/15"
            />
          </label>
          <Button size="lg" className="px-4" onClick={() => setCreating(true)}>
            <Plus />
            Criar novo
          </Button>
        </div>
      </div>

      {forms === null ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-40 animate-pulse rounded-2xl border border-border bg-card" />
          ))}
        </div>
      ) : forms.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-6 py-16 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ClipboardList className="size-7" />
          </span>
          <h2 className="mt-4 text-lg font-semibold text-foreground">Crie seu primeiro formulário</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Uma pergunta por vez, com a cara da sua marca. Cada resposta vira um lead no funil que você escolher.
          </p>
          <Button size="lg" className="mt-5 px-5" onClick={() => setCreating(true)}>
            <Plus />
            Criar formulário
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((form) => (
            <div
              key={form.id}
              onPointerEnter={() => router.prefetch(`/forms/${form.id}`)}
              className="group relative flex flex-col rounded-2xl border border-border bg-card p-5 transition-shadow hover:shadow-lg"
            >
              <Link href={`/forms/${form.id}`} className="absolute inset-0 rounded-2xl" aria-label={`Abrir ${form.title}`} />
              <div className="flex items-start justify-between gap-3">
                <h2 className="line-clamp-2 text-base font-semibold text-foreground">{form.title}</h2>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                    form.status === "published"
                      ? "bg-emerald-500/12 text-emerald-600"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {form.status === "published" ? "Publicado" : "Rascunho"}
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-muted-foreground">/{form.slug}</p>
              <div className="mt-auto flex items-center justify-between gap-2 pt-6">
                <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MessageSquareText className="size-4" />
                  <strong className="font-semibold text-foreground">{form.response_count}</strong>
                  {form.response_count === 1 ? "resposta" : "respostas"}
                </span>
                <span className="text-xs text-muted-foreground">editado {timeAgo(form.updated_at)}</span>
              </div>
              {form.status === "published" && (
                <div className="relative z-10 mt-3 flex gap-2 border-t border-border pt-3">
                  <Button variant="outline" size="sm" onClick={() => copyLink(form.slug)}>
                    <Copy />
                    Copiar link
                  </Button>
                  <a
                    href={publicFormUrl(form.slug)}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    <ExternalLink />
                    Abrir
                  </a>
                </div>
              )}
            </div>
          ))}
          {visible.length === 0 && (
            <p className="col-span-full py-10 text-center text-sm text-muted-foreground">
              Nenhum formulário com esse nome.
            </p>
          )}
        </div>
      )}

      <CreateFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
