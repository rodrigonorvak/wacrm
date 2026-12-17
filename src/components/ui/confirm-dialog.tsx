"use client";

import * as React from "react";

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
        <DialogHeader className="pr-0">
          <DialogTitle>{pending?.title}</DialogTitle>
          <DialogDescription className={pending?.description ? "leading-relaxed" : "sr-only"}>
            {pending?.description ?? "Confirme para continuar."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => close(false)}>
            {pending?.cancelLabel ?? "Cancelar"}
          </Button>
          <Button
            className={destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
            onClick={() => close(true)}
            autoFocus
          >
            {pending?.confirmLabel ?? "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
