"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Styled replacement for window.confirm():
 *   if (!(await confirmAction({ title: "Excluir?" }))) return;
 * Works anywhere on the client; the host is mounted once in the app layouts.
 */
export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let openConfirm: ((options: ConfirmOptions) => Promise<boolean>) | null = null;

export function confirmAction(options: ConfirmOptions | string): Promise<boolean> {
  const opts = typeof options === "string" ? { title: options } : options;
  // Host not mounted (e.g. a page outside the app shell): keep working.
  if (!openConfirm) return Promise.resolve(window.confirm(opts.description ? `${opts.title}\n\n${opts.description}` : opts.title));
  return openConfirm(opts);
}

export function ConfirmDialogHost() {
  const [pending, setPending] = React.useState<Pending | null>(null);

  React.useEffect(() => {
    openConfirm = (options) =>
      new Promise<boolean>((resolve) => {
        setPending({ ...options, resolve });
      });
    return () => {
      openConfirm = null;
    };
  }, []);

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  const destructive = pending?.destructive ?? true;

  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && close(false)}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader className="flex-row items-start gap-3 text-left">
          {destructive && (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="size-5" />
            </span>
          )}
          <div className="min-w-0 space-y-1 pt-0.5">
            <DialogTitle>{pending?.title}</DialogTitle>
            {pending?.description ? (
              <DialogDescription>{pending.description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">Confirme para continuar.</DialogDescription>
            )}
          </div>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            {pending?.cancelLabel ?? "Cancelar"}
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={() => close(true)} autoFocus>
            {pending?.confirmLabel ?? "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
