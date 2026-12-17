"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { InitialAvatar } from "@/components/ui/initial-avatar";
import { formatPhone } from "@/lib/contacts/format-phone";
import type { Contact } from "@/types";

const MAX_CONTACTS = 1000;

interface AddContactsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountId: string | null;
  userId: string | null;
  pipelineId: string;
  stageId: string;
  stageName?: string;
  onAdded: () => void;
}

export function AddContactsDialog({
  open,
  onOpenChange,
  accountId,
  userId,
  pipelineId,
  stageId,
  stageName,
  onAdded,
}: AddContactsDialogProps) {
  const supabase = useMemo(() => createClient(), []);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [inPipeline, setInPipeline] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !accountId || !pipelineId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setQuery("");
    setSelected(new Set());
    void (async () => {
      const [contactResult, dealResult] = await Promise.all([
        supabase
          .from("contacts")
          .select("*")
          .eq("account_id", accountId)
          .order("name")
          .limit(MAX_CONTACTS),
        supabase
          .from("deals")
          .select("contact_id")
          .eq("account_id", accountId)
          .eq("pipeline_id", pipelineId),
      ]);
      if (cancelled) return;
      if (contactResult.error) toast.error("Não foi possível carregar os contatos");
      setContacts((contactResult.data ?? []) as Contact[]);
      setInPipeline(new Set((dealResult.data ?? []).map((row) => row.contact_id as string)));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, accountId, pipelineId, supabase]);

  const normalized = query.trim().toLowerCase();
  const available = contacts.filter((contact) => !inPipeline.has(contact.id));
  const visible = available.filter((contact) =>
    !normalized ||
    (contact.name ?? "").toLowerCase().includes(normalized) ||
    (contact.phone ?? "").toLowerCase().includes(normalized) ||
    (contact.email ?? "").toLowerCase().includes(normalized),
  );
  const allVisibleSelected = visible.length > 0 && visible.every((contact) => selected.has(contact.id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((current) => {
      const next = new Set(current);
      for (const contact of visible) {
        if (allVisibleSelected) next.delete(contact.id);
        else next.add(contact.id);
      }
      return next;
    });
  }

  async function handleAdd() {
    if (!accountId || !userId || selected.size === 0 || saving) return;
    setSaving(true);
    const rows = available
      .filter((contact) => selected.has(contact.id))
      .map((contact) => ({
        user_id: userId,
        account_id: accountId,
        pipeline_id: pipelineId,
        stage_id: stageId,
        contact_id: contact.id,
        title: contact.name?.trim() || contact.phone || "Novo lead",
        value: 0,
        currency: "BRL",
        status: "open",
      }));
    const { error } = await supabase.from("deals").insert(rows);
    setSaving(false);
    if (error) {
      toast.error("Não foi possível adicionar os contatos");
      return;
    }
    toast.success(rows.length === 1 ? "1 contato adicionado" : `${rows.length} contatos adicionados`);
    onAdded();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Adicionar contatos{stageName ? ` em ${stageName}` : ""}</DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nome, telefone ou e-mail"
            aria-label="Buscar contato"
            className="pl-11"
          />
        </div>

        {visible.length > 0 && (
          <label className="flex cursor-pointer items-center gap-3 text-sm text-foreground">
            <Checkbox checked={allVisibleSelected} onCheckedChange={toggleAllVisible} />
            Selecionar todos ({visible.length})
          </label>
        )}

        <div className="-mx-3 h-[42dvh] overflow-y-auto">
          {loading ? (
            <div className="space-y-1 px-3" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="crm-skeleton h-12 rounded-2xl" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-muted-foreground">
              {available.length === 0 ? "Todos os contatos já estão neste funil." : "Nenhum contato encontrado."}
            </p>
          ) : (
            <ul>
              {visible.map((contact) => {
                const name = contact.name || contact.phone || contact.email || "Sem nome";
                return (
                  <li key={contact.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-field">
                      <Checkbox checked={selected.has(contact.id)} onCheckedChange={() => toggle(contact.id)} />
                      <InitialAvatar name={name} src={contact.avatar_url} className="size-9 text-sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-foreground">{name}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {[contact.phone && formatPhone(contact.phone), contact.email].filter(Boolean).join(" · ") || "Sem telefone"}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {contacts.length >= MAX_CONTACTS && (
          <p className="text-sm text-muted-foreground">Mostrando os primeiros {MAX_CONTACTS}. Busque para achar os outros.</p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" disabled={selected.size === 0 || saving} onClick={() => void handleAdd()}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Adicionar{selected.size > 0 ? ` ${selected.size}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
