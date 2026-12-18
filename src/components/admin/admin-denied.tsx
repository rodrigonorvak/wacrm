"use client";

import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CENTRAL_DENIED_MESSAGE } from "@/lib/auth/central";

/** No link to the CRM: the Central is a system of its own. */
export function AdminDenied() {
  async function leave() {
    await fetch("/api/central/session", { method: "DELETE" }).catch(() => undefined);
    window.location.href = "/central/login";
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <LockKeyhole className="size-9 text-primary" />
      <h1 className="text-lg font-semibold">Você não tem acesso à Central</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{CENTRAL_DENIED_MESSAGE}</p>
      <Button variant="outline" onClick={() => void leave()}>Entrar com outra conta</Button>
    </main>
  );
}
