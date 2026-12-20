"use client";

import { useState } from "react";
import { Copy, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPhone } from "@/lib/contacts/format-phone";
import type { Collaborator } from "@/lib/platform-collaborators";

export interface Created {
  id: string;
  email: string;
  /** Null for who already had a login. */
  invite: { link: string; sent: boolean; detail: string } | null;
}

/** What to say about the invite in the list; nothing once the person is in. */
export function inviteLabel(invite: Collaborator["invite"]): string | null {
  if (!invite || invite.status === "accepted") return null;
  if (invite.status === "sent") return "Convite enviado";
  return invite.status === "expired" ? "Convite vencido" : "Convite não enviado";
}

export async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? "Não foi possível concluir. Tente de novo.");
  return data;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Não foi possível concluir. Tente de novo.";

/** The link to make a password: its state, a copy of it and a new one. */
export function InviteDialog({
  endpoint,
  person,
  onClose,
  onSent,
}: {
  endpoint: string;
  person: Pick<Collaborator, "id" | "name" | "invite">;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const { invite } = person;
  const [phone, setPhone] = useState(invite?.phone ? formatPhone(invite.phone) : "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notSent = invite?.status === "not_sent";

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copiado.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie.");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const result = await send<Created>(`${endpoint}/${person.id}`, "PATCH", { invite: true, phone });
      await onSent();
      if (result.invite?.sent) {
        toast.success("Link enviado por WhatsApp.");
        onClose();
      }
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{notSent ? "O WhatsApp não saiu" : `Link de senha de ${person.name}`}</DialogTitle>
          <DialogDescription>
            {notSent
              ? `O acesso de ${person.name} está pronto. Copie o link e envie você, ou tente de novo.`
              : "A pessoa abre o link e cria a própria senha. Ele vale por 7 dias e só funciona uma vez."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          {notSent && invite?.error && <p className="text-sm text-muted-foreground">Motivo: {invite.error}</p>}
          {invite?.link && (
            <p className="rounded-lg bg-muted p-3 text-sm break-all select-all">{invite.link}</p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="invite-phone">WhatsApp</Label>
            <Input id="invite-phone" type="tel" inputMode="tel" autoComplete="off" required placeholder="(11) 99999-9999" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="submit" variant={invite?.link ? "outline" : "default"} disabled={sending}>
              {sending && <LoaderCircle className="mr-1.5 size-4 animate-spin" />}
              {invite?.link ? "Enviar novo link" : "Enviar link"}
            </Button>
            {invite?.link && (
              <Button type="button" disabled={sending} onClick={() => void copy(invite.link!)}>
                <Copy className="mr-1.5 size-4" /> Copiar link
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
