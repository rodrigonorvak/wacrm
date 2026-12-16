"use client";

import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

/** No link to the CRM: whoever has none would be sent right back here. */
export function AdminDenied() {
  async function leave() {
    await createClient().auth.signOut();
    window.location.href = "/login";
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <LockKeyhole className="size-9 text-primary" />
      <h1 className="text-lg font-semibold">Você não tem acesso ao painel</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Se você trabalha aqui, peça ao dono da plataforma para liberar ou reativar o seu acesso.
      </p>
      <Button variant="outline" onClick={() => void leave()}>Entrar com outra conta</Button>
    </main>
  );
}
