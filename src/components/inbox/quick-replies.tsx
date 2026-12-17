"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MoreHorizontal, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { InteractiveBuilder, blankButtonsPayload, withKind } from "@/components/interactive/interactive-builder";
import { WhatsAppPreview } from "@/components/interactive/interactive-preview";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/hooks/use-can";
import {
  interactivePayloadPreviewText,
  validateInteractivePayload,
  type InteractiveMessagePayload,
} from "@/lib/whatsapp/interactive";
import type { QuickReply, QuickReplyKind } from "@/types";

const textOf = (reply: QuickReply) =>
  (reply.kind === "interactive" && reply.interactive_payload
    ? interactivePayloadPreviewText(reply.interactive_payload)
    : reply.content_text) ?? "";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Saved replies: search, pick one into the message, and keep the list tidy. */
export function QuickReplies({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (reply: QuickReply) => void;
}) {
  const t = useTranslations("Inbox.composer");
  const canEdit = useCan("send-messages");
  const [items, setItems] = useState<QuickReply[] | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<QuickReply | "new" | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/quick-replies", { cache: "no-store" }).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    if (!data) toast.error("Não foi possível carregar as respostas rápidas.");
    setItems((current) => (data?.quick_replies as QuickReply[]) ?? current ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the request
    if (open) void load();
  }, [open, load]);

  async function remove(reply: QuickReply) {
    const ok = await confirmAction({
      title: `Excluir ${reply.title}?`,
      description: "Ela some para toda a equipe. Não dá para desfazer.",
      confirmLabel: "Excluir",
      destructive: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/quick-replies/${reply.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) await load();
    else toast.error("Não foi possível excluir a resposta.");
  }

  const term = plain(query.trim());
  const found = (items ?? []).filter((reply) => plain(`${reply.title} ${textOf(reply)}`).includes(term));

  return (
    <>
      <Dialog
        open={open && !editing}
        onOpenChange={(next) => {
          if (!next) setQuery("");
          onOpenChange(next);
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{t("quickReplies")}</DialogTitle>
          </DialogHeader>
          {items && items.length > 0 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar"
                aria-label="Buscar resposta rápida"
                className="pl-11"
              />
            </div>
          )}
          {!items ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1, 2].map((i) => <div key={i} className="crm-skeleton h-14 rounded-2xl" />)}
            </div>
          ) : found.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {items.length === 0 ? "Guarde aqui as mensagens que você mais repete." : "Nada encontrado."}
            </p>
          ) : (
            <ul className="-mx-3 max-h-[50dvh] overflow-y-auto">
              {found.map((reply) => (
                <li key={reply.id} className="group flex items-center rounded-2xl pr-1 transition-colors hover:bg-field">
                  <button
                    type="button"
                    onClick={() => onPick(reply)}
                    className="min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-left outline-none focus-visible:bg-field"
                  >
                    <span className="block truncate text-sm font-medium text-foreground">{reply.title}</span>
                    <span className="block truncate text-sm text-muted-foreground">{textOf(reply)}</span>
                  </button>
                  {canEdit && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Opções de ${reply.title}`}
                        className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 data-popup-open:opacity-100 max-lg:opacity-100"
                      >
                        <MoreHorizontal className="size-[18px]" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEditing(reply)}>Editar</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => void remove(reply)}>Excluir</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <DialogFooter>
              <Button type="button" onClick={() => setEditing("new")}>
                <Plus className="size-4" /> Nova resposta
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      <QuickReplyEditor
        open={open && editing !== null}
        reply={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </>
  );
}

type Draft = { title: string; kind: QuickReplyKind; text: string; payload: InteractiveMessagePayload };

type EditorProps = {
  reply?: QuickReply | null;
  /** A message with buttons already written in the conversation. */
  startFrom?: InteractiveMessagePayload;
  onClose: () => void;
  onSaved?: () => Promise<void> | void;
};

/** Create or edit one reply, with the WhatsApp preview beside it. */
export function QuickReplyEditor({ open, ...props }: EditorProps & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{props.reply ? "Editar resposta" : "Nova resposta"}</DialogTitle>
        </DialogHeader>
        {open && <EditorBody key={props.reply?.id ?? "new"} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function EditorBody({ reply, startFrom, onClose, onSaved }: EditorProps) {
  const [draft, setDraft] = useState<Draft>(() => ({
    title: reply?.title ?? "",
    kind: reply?.kind ?? (startFrom ? "interactive" : "text"),
    text: reply?.content_text ?? "",
    payload: reply?.interactive_payload ?? startFrom ?? blankButtonsPayload(),
  }));
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  const ready =
    draft.title.trim() !== "" &&
    (draft.kind === "text" ? draft.text.trim() !== "" : validateInteractivePayload(draft.payload).ok);

  async function save() {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const res = await fetch(reply ? `/api/quick-replies/${reply.id}` : "/api/quick-replies", {
        method: reply ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title.trim(),
          kind: draft.kind,
          ...(draft.kind === "text" ? { content_text: draft.text } : { interactive_payload: draft.payload }),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Não foi possível salvar a resposta.");
        return;
      }
      toast.success("Resposta salva");
      await onSaved?.();
      onClose();
    } catch {
      toast.error("Não foi possível salvar a resposta.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="grid gap-7 sm:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="quick-reply-title">Nome</Label>
            <Input
              id="quick-reply-title"
              autoFocus
              value={draft.title}
              onChange={(event) => set({ title: event.target.value })}
              placeholder="Horário de atendimento"
            />
          </div>
          <Segmented
            aria-label="Tipo da resposta"
            value={draft.kind === "text" ? "text" : draft.payload.kind}
            onChange={(next) =>
              set(next === "text" ? { kind: "text" } : { kind: "interactive", payload: withKind(draft.payload, next) })
            }
            options={[
              { value: "text", label: "Texto" },
              { value: "buttons", label: "Botões" },
              { value: "list", label: "Lista" },
            ]}
          />
          {draft.kind === "text" ? (
            <div className="space-y-2">
              <Label htmlFor="quick-reply-text">Mensagem</Label>
              <Textarea
                id="quick-reply-text"
                value={draft.text}
                onChange={(event) => set({ text: event.target.value })}
                className="min-h-36"
              />
            </div>
          ) : (
            <InteractiveBuilder value={draft.payload} onChange={(payload) => set({ payload })} showPreview={false} showKind={false} />
          )}
        </div>
        <WhatsAppPreview {...(draft.kind === "text" ? { text: draft.text } : { payload: draft.payload })} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
        <Button type="button" disabled={!ready || saving} onClick={() => void save()}>
          {saving && <Loader2 className="size-4 animate-spin" />} Salvar
        </Button>
      </DialogFooter>
    </>
  );
}
