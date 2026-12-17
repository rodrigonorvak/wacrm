"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, LoaderCircle, MoreHorizontal, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/admin/user-avatar";
import { Skeleton } from "@/components/dashboard/skeleton";
import { AppSelect } from "@/components/ui/app-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPhone } from "@/lib/contacts/format-phone";
import { jobOf, PLATFORM_AREAS, type PlatformArea } from "@/lib/platform-areas";
import type { Collaborator } from "@/lib/platform-collaborators";

const ENDPOINT = "/api/platform-admin/collaborators";

const SALES = "Comercial";

const jobName = (person: Collaborator) => (person.system === "crm" ? SALES : jobOf(person.areas));

interface Created {
  id: string;
  email: string;
  /** Null for who already had a login. */
  invite: { link: string; sent: boolean; detail: string } | null;
}

/** What to say about the invite in the list; nothing once the person is in. */
function inviteLabel(invite: Collaborator["invite"]): string | null {
  if (!invite || invite.status === "accepted") return null;
  if (invite.status === "sent") return "Convite enviado";
  return invite.status === "expired" ? "Convite vencido" : "Convite não enviado";
}

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? "Não foi possível concluir. Tente de novo.");
  return data;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Não foi possível concluir. Tente de novo.";

/** People who work in the master panel. Only the owner sees this. */
export function Collaborators() {
  const [people, setPeople] = useState<Collaborator[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Collaborator | "new" | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(ENDPOINT, { cache: "no-store" }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setFailed(!response?.ok || !data);
    if (response?.ok && data) setPeople(data.collaborators as Collaborator[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  async function change(person: Collaborator, body: object, done: string) {
    setBusyId(person.id);
    try {
      await send(`${ENDPOINT}/${person.id}`, "PATCH", body);
      if (done) toast.success(done);
      await load();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusyId(null);
    }
  }

  async function toggle(person: Collaborator) {
    if (
      person.active &&
      !(await confirmAction({
        title: `Desativar ${person.name}?`,
        description:
          person.system === "crm"
            ? "A pessoa perde o acesso ao CRM em alguns minutos. Os contatos e as vendas dela continuam lá. Você pode reativar quando quiser."
            : "O acesso é cortado na hora. Você pode reativar quando quiser.",
        confirmLabel: "Desativar",
        destructive: true,
      }))
    )
      return;
    await change(
      person,
      { active: !person.active },
      person.active ? `${person.name} não entra mais no sistema.` : `${person.name} voltou a ter acesso.`,
    );
  }

  async function remove(person: Collaborator) {
    const confirmed = await confirmAction({
      title: `Excluir ${person.name} do painel?`,
      description: person.hasAccount
        ? "A pessoa sai do painel e as contas de anúncios dela ficam sem gestor. O login e os dados do CRM dela continuam."
        : "O login é apagado e as contas de anúncios dela ficam sem gestor. Não dá para desfazer.",
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!confirmed) return;
    setBusyId(person.id);
    try {
      await send(`${ENDPOINT}/${person.id}`, "DELETE");
      toast.success(`${person.name} saiu do painel.`);
      await load();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusyId(null);
    }
  }

  const inviting = people?.find((person) => person.id === invitingId);

  return (
    <section className="dash-panel mb-6 text-foreground">
      <div className="dash-panel-header flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-semibold">Colaboradores</h2>
          <p className="text-sm text-muted-foreground">Quem trabalha na Malybo e o que cada um pode abrir.</p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <UserPlus className="mr-1.5 size-4" /> Novo colaborador
        </Button>
      </div>

      {failed ? (
        <div className="flex flex-wrap items-center gap-3 px-5 py-6 text-sm text-red-600" role="alert">
          Não foi possível carregar os colaboradores.
          <Button variant="outline" size="sm" onClick={() => void load()}>Tentar de novo</Button>
        </div>
      ) : !people ? (
        <div className="p-5"><Skeleton className="h-14 w-full" /></div>
      ) : people.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Só você por aqui. Adicione alguém e a pessoa recebe no WhatsApp o link para criar a senha.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {people.map((person) => (
            <li key={person.id} className="flex items-center gap-3 px-5 py-3">
              <span className={person.active ? "shrink-0" : "shrink-0 opacity-50"}>
                <UserAvatar name={person.name} src={person.photo} size={40} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {person.name}
                  {!person.active && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                      Desativado
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">{person.email}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {jobName(person)}: {person.system === "crm" ? "CRM" : PLATFORM_AREAS.filter((area) => person.areas.includes(area.key)).map((area) => area.label).join(", ")}
                  {inviteLabel(person.invite) && ` · ${inviteLabel(person.invite)}`}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon" disabled={busyId === person.id} aria-label={`Opções de ${person.name}`} />
                  }
                >
                  {busyId === person.id ? <LoaderCircle className="size-4 animate-spin" /> : <MoreHorizontal className="size-4" />}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {person.active && (person.system === "crm" || !person.hasAccount) && (
                    <DropdownMenuItem onClick={() => setInvitingId(person.id)}>
                      {inviteLabel(person.invite) ? "Ver convite" : "Enviar link de senha"}
                    </DropdownMenuItem>
                  )}
                  {person.system === "panel" && (
                    <DropdownMenuItem onClick={() => setEditing(person)}>Mudar áreas</DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => void toggle(person)}>
                    {person.active ? "Desativar" : "Reativar"}
                  </DropdownMenuItem>
                  {person.system === "panel" && (
                    <DropdownMenuItem variant="destructive" onClick={() => void remove(person)}>Excluir</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <CollaboratorForm
          person={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (created) => {
            setEditing(null);
            await load();
            if (!created) toast.success("Áreas atualizadas.");
            else if (!created.invite) toast.success("Acesso liberado. A pessoa entra com o e-mail e a senha que já usa.");
            else if (created.invite.sent) toast.success("Convite enviado por WhatsApp.");
            else setInvitingId(created.id);
          }}
        />
      )}
      {inviting && <InviteDialog person={inviting} onClose={() => setInvitingId(null)} onSent={load} />}
    </section>
  );
}

function CollaboratorForm({
  person,
  onClose,
  onSaved,
}: {
  person: Collaborator | null;
  onClose: () => void;
  onSaved: (created: Created | null) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [job, setJob] = useState<string>(person ? jobOf(person.areas) : SALES);
  const [areas, setAreas] = useState<PlatformArea[]>(person?.areas ?? ["ads"]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const custom = job === "Personalizado";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const chosen = custom ? areas : (["ads"] satisfies PlatformArea[]);
    if (chosen.length === 0) {
      setError("Escolha pelo menos uma área.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (person) {
        await send(`${ENDPOINT}/${person.id}`, "PATCH", { areas: chosen });
        await onSaved(null);
      } else {
        await onSaved(await send<Created>(ENDPOINT, "POST", {
          name,
          phone,
          email,
          ...(job === SALES ? { system: "crm" } : { system: "panel", areas: chosen }),
        }));
      }
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{person ? `Áreas de ${person.name}` : "Novo colaborador"}</DialogTitle>
          <DialogDescription>
            {person
              ? "Gestor de tráfego vê só as contas de anúncios passadas para ele."
              : "A pessoa recebe no WhatsApp as boas-vindas da Malybo, com o botão para o primeiro acesso."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-4">
          {!person && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="collaborator-name">Nome completo</Label>
                <Input id="collaborator-name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="collaborator-phone">WhatsApp</Label>
                <Input id="collaborator-phone" type="tel" inputMode="tel" autoComplete="off" required placeholder="(11) 99999-9999" value={phone} onChange={(event) => setPhone(event.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="collaborator-email">E-mail</Label>
                <Input id="collaborator-email" type="email" autoComplete="off" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
            </>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="collaborator-job">Função</Label>
            <AppSelect id="collaborator-job" aria-label="Função" value={job} onChange={setJob}>
              {!person && <option value={SALES}>{SALES}</option>}
              <option value="Gestor de tráfego">Gestor de tráfego</option>
              <option value="Personalizado">Personalizado</option>
            </AppSelect>
            {!person && (
              <p className="text-xs text-muted-foreground">
                {job === SALES
                  ? "Entra só no CRM, para atender os leads da agência."
                  : custom
                    ? "Entra só neste painel, nas áreas marcadas abaixo."
                    : "Entra só neste painel e vê as contas de anúncios passadas para ele."}
              </p>
            )}
          </div>
          {custom && (
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-sm font-medium">Áreas liberadas</legend>
              {PLATFORM_AREAS.map((area) => (
                <label key={area.key} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-muted">
                  <Checkbox
                    checked={areas.includes(area.key)}
                    onCheckedChange={(checked) =>
                      setAreas((current) =>
                        checked ? [...current, area.key] : current.filter((key) => key !== area.key),
                      )
                    }
                  />
                  {area.label}
                </label>
              ))}
            </fieldset>
          )}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving && <LoaderCircle className="mr-1.5 size-4 animate-spin" />}
              {person ? "Salvar áreas" : "Adicionar e enviar convite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The link to make a password: its state, a copy of it and a new one. */
function InviteDialog({
  person,
  onClose,
  onSent,
}: {
  person: Collaborator;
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
      const result = await send<Created>(`${ENDPOINT}/${person.id}`, "PATCH", { invite: true, phone });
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
