"use client";

import { useRouter } from "next/navigation";
import { MessageCircle, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InitialAvatar } from "@/components/ui/initial-avatar";
import { formatPhone } from "@/lib/contacts/format-phone";
import type { ContactWithTags } from "@/lib/contacts/contacts-cache";
import type { Contact } from "@/types";
import { cn } from "@/lib/utils";

const COLUMNS = "grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.3fr)_88px_72px] items-center gap-4 pr-3 pl-5";

function since(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.ceil((today.getTime() - date.getTime()) / 86_400_000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  return date
    .toLocaleDateString("pt-BR", {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() === today.getFullYear() ? {} : { year: "2-digit" }),
    })
    .replace(".", "");
}

export function ContactTableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando contatos" className="overflow-hidden rounded-3xl bg-card px-5 py-3">
      {[0, 1, 2, 3, 4, 5, 6].map((index) => (
        <div key={index} className="flex items-center gap-3.5 py-3">
          <span className="crm-skeleton size-10 !rounded-full" />
          <span className="crm-skeleton h-4 w-1/4" />
          <span className="crm-skeleton ml-auto h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

/** Computer contacts list. The photo turns into a checkbox on hover. */
export function ContactTable({ contacts, selected, unnamed, canEdit, onToggle, onToggleAll, onOpen, onEdit, onDelete }: {
  contacts: ContactWithTags[];
  selected: Set<string>;
  unnamed: string;
  canEdit: boolean;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  onEdit: (contact: Contact) => void;
  onDelete: (contact: Contact) => void;
}) {
  const router = useRouter();

  async function openConversation(contactId: string) {
    const { data, error } = await createClient()
      .from("conversations")
      .select("id")
      .eq("contact_id", contactId)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1);
    if (error) toast.error("Não foi possível abrir a conversa.");
    else if (data?.[0]) router.push(`/inbox?c=${data[0].id}`);
    else toast.info("Este contato ainda não tem conversa no WhatsApp.");
  }

  const picking = selected.size > 0;
  const all = contacts.every((contact) => selected.has(contact.id));

  return (
    <div className="overflow-hidden rounded-3xl bg-card">
      <div className={cn(COLUMNS, "h-11 border-b border-border text-[13px] text-muted-foreground")}>
        <span className="flex items-center gap-3.5">
          <span className="flex w-10 justify-center">
            <Checkbox checked={all} indeterminate={!all && picking} onCheckedChange={onToggleAll} aria-label="Selecionar todos os contatos desta página" />
          </span>
          Nome
        </span>
        <span>Telefone</span>
        <span>Funil</span>
        <span>Etiquetas</span>
        <span>Entrou</span>
        <span />
      </div>
      <ul className="crm-stagger">
        {contacts.map((contact) => {
          const name = contact.name || contact.email || unnamed;
          const detail = [contact.company, contact.name ? contact.email : null].filter(Boolean).join(", ");
          const checked = selected.has(contact.id);
          const funnel = contact.pipelines?.[0];
          const more = (contact.pipelines?.length ?? 0) - 1;
          const tags = contact.tags ?? [];
          return (
            <li
              key={contact.id}
              className={cn(
                COLUMNS,
                "group relative min-h-[68px] py-2.5 transition-colors not-last:after:absolute not-last:after:right-5 not-last:after:bottom-0 not-last:after:left-[74px] not-last:after:h-px not-last:after:bg-border",
                checked ? "bg-primary/[0.06]" : "hover:bg-muted/50",
              )}
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="relative z-10 flex size-10 shrink-0 items-center justify-center">
                  <InitialAvatar
                    name={name}
                    src={contact.avatar_url}
                    className={cn("size-10 text-[15px] transition-opacity group-hover:opacity-0 group-focus-within:opacity-0", (checked || picking) && "opacity-0")}
                  />
                  <span className={cn("absolute inset-0 flex items-center justify-center transition-opacity group-hover:opacity-100 group-focus-within:opacity-100", checked || picking ? "opacity-100" : "opacity-0")}>
                    <Checkbox checked={checked} onCheckedChange={() => onToggle(contact.id)} aria-label={`Selecionar ${name}`} />
                  </span>
                </span>
                <span className="min-w-0">
                  {/* The button covers the whole row; the controls sit above it. */}
                  <button type="button" onClick={() => onOpen(contact.id)} className="block max-w-full truncate text-left text-[15px] font-medium text-foreground outline-none after:absolute after:inset-0 focus-visible:underline">
                    {name}
                  </button>
                  {detail && <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>}
                </span>
              </div>
              <span className="truncate text-sm text-muted-foreground tabular-nums">{contact.phone ? formatPhone(contact.phone) : ""}</span>
              <span className="min-w-0">
                {funnel && (
                  <>
                    <span className="flex items-center gap-2 text-sm text-foreground">
                      <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: funnel.stageColor || "#94a3b8" }} />
                      <span className="truncate">{funnel.stage ?? funnel.name}</span>
                    </span>
                    {funnel.stage && (
                      <span className="block truncate pl-4 text-[13px] text-muted-foreground">{funnel.name}{more > 0 ? ` e mais ${more}` : ""}</span>
                    )}
                  </>
                )}
              </span>
              <span className="truncate text-sm text-foreground" title={tags.map((tag) => tag.name).join(", ")}>
                {tags.slice(0, 2).map((tag) => (
                  <span key={tag.id} className="mr-3 inline-flex items-center gap-1.5">
                    <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                    {tag.name}
                  </span>
                ))}
                {tags.length > 2 && <span className="text-muted-foreground">+{tags.length - 2}</span>}
              </span>
              <span className="text-sm text-muted-foreground" title={new Date(contact.created_at).toLocaleString("pt-BR")}>{since(contact.created_at)}</span>
              <span className="relative z-10 flex justify-end">
                {contact.phone && (
                  <button
                    type="button"
                    aria-label={`Abrir conversa com ${name}`}
                    title="Abrir conversa"
                    onClick={() => void openConversation(contact.id)}
                    className="flex size-9 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-all hover:bg-primary hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <MessageCircle className="size-[18px]" />
                  </button>
                )}
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label={`Opções de ${name}`} className="flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-popup-open:bg-muted">
                      <MoreHorizontal className="size-[18px]" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onEdit(contact)}><Pencil className="size-4" /> Editar</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => onDelete(contact)}><Trash2 className="size-4" /> Excluir</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
