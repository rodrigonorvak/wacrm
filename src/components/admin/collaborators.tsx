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
import { jobOf, PLATFORM_AREAS, type PlatformArea } from "@/lib/platform-areas";
import type { Collaborator } from "@/lib/platform-collaborators";

const ENDPOINT = "/api/platform-admin/collaborators";

interface Access {
  email: string;
  /** Null when it cannot be shown: only who made it just now sees it. */
  password: string | null;
  /** Set when opened from the list, not right after creating. */
  person?: Collaborator;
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
  const [access, setAccess] = useState<Access | null>(null);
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

  async function change(person: Collaborator, body: object, done?: string) {
    setBusyId(person.id);
    try {
      const result = await send<Partial<Access>>(`${ENDPOINT}/${person.id}`, "PATCH", body);
      if (result.email && result.password) setAccess({ email: result.email, password: result.password });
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
        description: "O acesso ao painel é cortado na hora. Você pode reativar quando quiser.",
        confirmLabel: "Desativar",
        destructive: true,
      }))
    )
      return;
    await change(
      person,
      { active: !person.active },
      person.active ? `${person.name} não entra mais no painel.` : `${person.name} voltou a ter acesso.`,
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

  async function newPassword(person: Collaborator) {
    const confirmed = await confirmAction({
      title: `Criar nova senha para ${person.name}?`,
      description: "A senha atual deixa de funcionar.",
      confirmLabel: "Criar nova senha",
    });
    if (confirmed) await change(person, { new_password: true });
  }

  return (
    <section className="dash-panel mb-6 text-foreground">
      <div className="dash-panel-header flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-semibold">Colaboradores</h2>
          <p className="text-sm text-muted-foreground">Quem trabalha no painel e o que cada um pode abrir.</p>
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
          Só você usa o painel. Crie um colaborador para dividir o trabalho sem dar acesso a tudo.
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
                  {jobOf(person.areas)}: {PLATFORM_AREAS.filter((area) => person.areas.includes(area.key)).map((area) => area.label).join(", ")}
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
                  <DropdownMenuItem onClick={() => setAccess({ email: person.email ?? "", password: null, person })}>
                    Ver acesso
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setEditing(person)}>Mudar áreas</DropdownMenuItem>
                  {!person.hasAccount && (
                    <DropdownMenuItem onClick={() => void newPassword(person)}>Criar nova senha</DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => void toggle(person)}>
                    {person.active ? "Desativar" : "Reativar"}
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => void remove(person)}>Excluir</DropdownMenuItem>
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
            if (created) setAccess(created);
            else toast.success("Áreas atualizadas.");
            await load();
          }}
        />
      )}
      {access && (
        <AccessDialog
          access={access}
          onClose={() => setAccess(null)}
          onNewPassword={(person) => {
            setAccess(null);
            void newPassword(person);
          }}
        />
      )}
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
  onSaved: (created: Access | null) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [job, setJob] = useState<string>(person ? jobOf(person.areas) : "Gestor de tráfego");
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
        await onSaved(await send<Access>(ENDPOINT, "POST", { name, email, areas: chosen }));
      }
    } catch (failure) {
      setError(messageOf(failure));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{person ? `Áreas de ${person.name}` : "Novo colaborador"}</DialogTitle>
          <DialogDescription>
            Gestor de tráfego vê só as contas de anúncios passadas para ele.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void save(event)} className="grid gap-4">
          {!person && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="collaborator-name">Nome</Label>
                <Input id="collaborator-name" className="h-10" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="collaborator-email">E-mail</Label>
                <Input id="collaborator-email" className="h-10" type="email" autoComplete="off" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
            </>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="collaborator-job">Função</Label>
            <AppSelect id="collaborator-job" aria-label="Função" value={job} onChange={setJob}>
              <option value="Gestor de tráfego">Gestor de tráfego</option>
              <option value="Personalizado">Personalizado</option>
            </AppSelect>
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
              {person ? "Salvar áreas" : "Criar colaborador"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccessDialog({
  access,
  onClose,
  onNewPassword,
}: {
  access: Access;
  onClose: () => void;
  onNewPassword: (person: Collaborator) => void;
}) {
  const { person } = access;
  const login = `${window.location.origin}/login`;
  const text = [`Entrar em: ${login}`, `E-mail: ${access.email}`, access.password && `Senha: ${access.password}`]
    .filter(Boolean)
    .join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Acesso copiado.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie.");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{person ? `Acesso de ${person.name}` : "Acesso pronto"}</DialogTitle>
          <DialogDescription>
            {access.password
              ? "Copie e envie para a pessoa. A senha só aparece agora; depois, só criando outra."
              : person && !person.hasAccount
                ? "A senha não fica guardada. Se a pessoa não tem mais a dela, crie uma nova."
                : "Esta pessoa já usava o CRM: entra com o e-mail e a senha que já tem."}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted p-3 text-sm break-words whitespace-pre-line select-all">{text}</p>
        {person && !person.active && (
          <p className="text-sm text-muted-foreground">Esta pessoa está desativada. Reative para ela entrar no painel.</p>
        )}
        <DialogFooter>
          {person && !person.hasAccount ? (
            <Button variant="outline" onClick={() => onNewPassword(person)}>Criar nova senha</Button>
          ) : (
            <Button variant="outline" onClick={onClose}>Fechar</Button>
          )}
          <Button onClick={() => void copy()}>
            <Copy className="mr-1.5 size-4" /> Copiar acesso
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
