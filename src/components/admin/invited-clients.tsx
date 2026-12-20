"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LoaderCircle, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { InviteDialog, inviteLabel, messageOf, send, type Created } from "@/components/admin/invite-dialog";
import { UserAvatar } from "@/components/admin/user-avatar";
import { Skeleton } from "@/components/dashboard/skeleton";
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
import type { InvitedClient } from "@/lib/platform-clients";

const ENDPOINT = "/api/platform-admin/clients";

/** Clients who did not come through the contract. Only the owner sees this. */
export function InvitedClients() {
  const [clients, setClients] = useState<InvitedClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [invitingId, setInvitingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(ENDPOINT, { cache: "no-store" }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setFailed(!response?.ok || !data);
    if (response?.ok && data) setClients(data.clients as InvitedClient[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  const inviting = clients?.find((client) => client.id === invitingId);

  return (
    <section className="dash-panel text-foreground">
      <div className="dash-panel-header flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-semibold">Clientes sem formulário</h2>
          <p className="text-sm text-muted-foreground">Para quem já é cliente e não passou pelo contrato do site.</p>
        </div>
        <Button onClick={() => setAdding(true)}>
          <UserPlus className="mr-1.5 size-4" /> Novo cliente
        </Button>
      </div>

      {failed ? (
        <div className="flex flex-wrap items-center gap-3 px-5 py-6 text-sm text-red-600" role="alert">
          Não foi possível carregar os clientes.
          <Button variant="outline" size="sm" onClick={() => void load()}>Tentar de novo</Button>
        </div>
      ) : !clients ? (
        <div className="p-5"><Skeleton className="h-14 w-full" /></div>
      ) : clients.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Nenhum cliente por aqui. Adicione um e ele recebe no WhatsApp o botão para criar a senha.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {clients.map((client) => (
            <li key={client.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <UserAvatar name={client.company} src={null} size={40} />
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-medium">{client.company}</p>
                <p className="truncate text-xs text-muted-foreground">{client.name} · {client.email}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {inviteLabel(client.invite) ?? "Senha criada"}
                  {client.adAccounts.length > 0 && ` · Meta: ${client.adAccounts.join(", ")}`}
                </p>
              </div>
              <div className="flex gap-2">
                {client.invite.status !== "accepted" && (
                  <Button variant="outline" size="sm" onClick={() => setInvitingId(client.id)}>Ver convite</Button>
                )}
                {client.adAccounts.length === 0 && (
                  <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/central/anuncios?vincular=1" />}>
                    Vincular Meta
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <ClientForm
          onClose={() => setAdding(false)}
          onSaved={async (created) => {
            setAdding(false);
            await load();
            if (created.invite?.sent) toast.success("Convite enviado por WhatsApp.");
            else setInvitingId(created.id);
          }}
        />
      )}
      {inviting && (
        <InviteDialog endpoint={ENDPOINT} person={inviting} onClose={() => setInvitingId(null)} onSent={load} />
      )}
    </section>
  );
}

const FIELDS = [
  { key: "name", label: "Nome completo", type: "text", maxLength: 120 },
  { key: "company", label: "Empresa", type: "text", maxLength: 120 },
  { key: "phone", label: "WhatsApp", type: "tel", placeholder: "(11) 99999-9999" },
  { key: "email", label: "E-mail", type: "email", maxLength: 254 },
] as const;

function ClientForm({ onClose, onSaved }: { onClose: () => void; onSaved: (created: Created) => Promise<void> }) {
  const [values, setValues] = useState({ name: "", company: "", phone: "", email: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSaved(await send<Created>(ENDPOINT, "POST", values));
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo cliente</DialogTitle>
          <DialogDescription>
            A empresa é criada já aprovada e o cliente recebe no WhatsApp o botão para criar a senha.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-4">
          {FIELDS.map(({ key, label, ...field }) => (
            <div key={key} className="grid gap-1.5">
              <Label htmlFor={`client-${key}`}>{label}</Label>
              <Input
                {...field}
                id={`client-${key}`}
                required
                autoComplete="off"
                value={values[key]}
                onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
              />
            </div>
          ))}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving && <LoaderCircle className="mr-1.5 size-4 animate-spin" />}
              Adicionar e enviar convite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
