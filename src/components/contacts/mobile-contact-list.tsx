"use client";

import { MessageCircle } from "lucide-react";
import type { ContactWithTags } from "@/lib/contacts/contacts-cache";
import { formatPhone } from "@/lib/contacts/format-phone";
import { InitialAvatar } from "@/components/ui/initial-avatar";

const DAY = 86_400_000;

/** "Hoje", "Ontem", "Últimos 7 dias" and then the month. */
function periodOf(iso: string): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const date = new Date(iso);
  const age = start.getTime() - date.getTime();
  if (age <= 0) return "Hoje";
  if (age <= DAY) return "Ontem";
  if (age <= 6 * DAY) return "Últimos 7 dias";
  const month = date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return month.charAt(0).toUpperCase() + month.slice(1);
}

export function MobileContactListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando contatos" className="overflow-hidden rounded-[26px] bg-[var(--m-tile)]">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="flex items-center gap-3 px-3.5 py-3">
          <span className="crm-skeleton size-12 rounded-full" />
          <span className="flex-1 space-y-2">
            <span className="crm-skeleton block h-4 w-2/5 rounded-full" />
            <span className="crm-skeleton block h-3 w-3/5 rounded-full" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Phone contacts: grouped by when they arrived, with WhatsApp one tap away. */
export function MobileContactList({
  contacts,
  unnamed,
  onOpen,
}: {
  contacts: ContactWithTags[];
  unnamed: string;
  onOpen: (contactId: string) => void;
}) {
  const groups: { title: string; contacts: ContactWithTags[] }[] = [];
  for (const contact of contacts) {
    const title = periodOf(contact.created_at);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.contacts.push(contact);
    else groups.push({ title, contacts: [contact] });
  }

  return (
    <div className="space-y-5">
      {groups.map((group, groupIndex) => (
        <section key={`${group.title}-${groupIndex}`}>
          <h2 className="flex items-baseline justify-between px-1.5 pb-2 text-[13px] text-muted-foreground">
            <span className="font-medium">{group.title}</span>
            <span className="tabular-nums">{group.contacts.length}</span>
          </h2>
          <ul className="crm-stagger overflow-hidden rounded-[26px] bg-[var(--m-tile)]">
            {group.contacts.map((contact) => {
              const name = contact.name || contact.email || unnamed;
              const stage = contact.pipelines?.[0];
              const color = stage?.stageColor || "#8a8a93";
              const digits = contact.phone?.replace(/\D/g, "");
              const details = contact.company || (contact.phone ? formatPhone(contact.phone) : contact.email);
              const tags = contact.tags ?? [];
              return (
                <li key={contact.id} className="relative flex items-center after:absolute after:right-0 after:bottom-0 after:left-[74px] after:h-px after:bg-border last:after:hidden">
                  <button
                    type="button"
                    onClick={() => onOpen(contact.id)}
                    className="flex min-h-[76px] min-w-0 flex-1 items-center gap-3 py-3 pl-3.5 text-left transition-opacity active:opacity-60 [-webkit-tap-highlight-color:transparent]"
                  >
                    <InitialAvatar name={name} src={contact.avatar_url} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold text-foreground">{name}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-muted-foreground tabular-nums">{details || "Sem telefone"}</span>
                      {(stage || tags.length > 0) && (
                        <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
                          {stage && (
                            <span
                              className="inline-flex h-[22px] min-w-0 items-center gap-1.5 rounded-full px-2 text-[11.5px] font-medium"
                              style={{
                                backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
                                color: `color-mix(in srgb, ${color} 62%, var(--foreground))`,
                              }}
                            >
                              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                              <span className="truncate">{stage.stage ?? stage.name}</span>
                            </span>
                          )}
                          {tags.slice(0, 1).map((tag) => (
                            <span
                              key={tag.id}
                              className="inline-flex h-[22px] min-w-0 items-center rounded-full px-2 text-[11.5px] font-medium"
                              style={{
                                backgroundColor: `color-mix(in srgb, ${tag.color} 16%, transparent)`,
                                color: `color-mix(in srgb, ${tag.color} 62%, var(--foreground))`,
                              }}
                            >
                              <span className="truncate">{tag.name}</span>
                            </span>
                          ))}
                          {tags.length > 1 && <span className="text-[11.5px] text-muted-foreground">+{tags.length - 1}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                  {digits ? (
                    <a
                      href={`https://wa.me/${digits}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`WhatsApp de ${name}`}
                      className="mr-3.5 ml-2 flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--m-inner)] text-foreground transition-transform active:scale-90"
                    >
                      <MessageCircle className="size-[19px]" strokeWidth={1.9} />
                    </a>
                  ) : (
                    <span className="w-3.5" />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
