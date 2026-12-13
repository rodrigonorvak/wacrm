"use client";

import { useEffect } from "react";

/** Errors that mean "a new version was published while this tab was open". */
function isStaleBuildError(error: Error) {
  const text = `${error.name} ${error.message}`;
  return /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|Failed to fetch RSC|server action/i.test(
    text,
  );
}

const RELOAD_KEY = "crm:auto-reloaded-at";

export function ErrorScreen({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const stale = isStaleBuildError(error);

  useEffect(() => {
    console.error("[CRM] Erro na tela:", error);
    if (!stale) return;
    // A new version is live: reload once to pick it up (guarded so a real
    // failure can't loop).
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 30_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  }, [error, stale]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-[0_8px_24px_rgb(15_23_42_/_6%)]">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {stale ? (
              <>
                <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                <path d="M21 3v5h-5" />
              </>
            ) : (
              <>
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
                <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
              </>
            )}
          </svg>
        </div>
        <h2 className="text-base font-semibold text-foreground">
          {stale ? "O CRM foi atualizado" : "Algo deu errado nesta tela"}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {stale
            ? "Estamos carregando a versão nova. Se não recarregar sozinho, clique abaixo."
            : "Tente de novo. Se continuar, recarregue a página."}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          {!stale && (
            <button
              type="button"
              onClick={retry}
              className="h-9 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Tentar de novo
            </button>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Recarregar página
          </button>
        </div>
        {!stale && (
          <p className="mt-4 break-words font-mono text-[11px] text-muted-foreground/80">
            {error.message || "Erro sem descrição"}
            {error.digest ? ` · ${error.digest}` : ""}
          </p>
        )}
      </div>
    </div>
  );
}
