'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, UserPlus } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { formatPhone } from '@/lib/contacts/format-phone';
import { Button } from '@/components/ui/button';
import { InitialAvatar } from '@/components/ui/initial-avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Contact } from '@/types';

/** The person behind a lead: someone already in the CRM, or someone typed in now. */
export type PickedContact =
  | { kind: 'existing'; contact: Contact }
  | { kind: 'new'; name: string; phone: string };

const COLUMNS = 'id, user_id, account_id, name, phone, email, company, avatar_url, created_at, updated_at';

export function contactLabel(contact: Contact): string {
  return contact.name || contact.phone || contact.email || 'Contato';
}

/** What to look for: a typed phone is matched by its digits only. */
export function contactSearchFilter(text: string): string | null {
  const query = text.trim().replace(/[(),.%*"\\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (query.length < 2) return null;
  const digits = text.replace(/\D/g, '');
  const filters = [`name.ilike.%${query}%`, `email.ilike.%${query}%`];
  if (digits.length >= 3) filters.push(`phone.ilike.%${digits}%`);
  return filters.join(',');
}

export function ContactPicker({
  accountId,
  value,
  onChange,
  allowCreate,
}: {
  accountId: string | null;
  value: PickedContact | null;
  onChange: (value: PickedContact | null) => void;
  allowCreate: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ query: string; contacts: Contact[] } | null>(null);
  const text = query.trim();
  const searching = !value;

  useEffect(() => {
    if (!searching || !accountId) return;
    let alive = true;
    // A short wait avoids one request per key. An empty box lists who was touched last.
    const timer = window.setTimeout(async () => {
      const filter = contactSearchFilter(text);
      let request = supabase.from('contacts').select(COLUMNS).eq('account_id', accountId);
      request = filter ? request.or(filter).order('name') : request.order('updated_at', { ascending: false });
      const { data } = await request.limit(filter ? 20 : 5);
      if (alive) setResult({ query: text, contacts: (data ?? []) as Contact[] });
    }, text ? 250 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searching, accountId, text, supabase]);

  if (value?.kind === 'existing') {
    const { contact } = value;
    const detail = [contact.phone && formatPhone(contact.phone), contact.email].filter(Boolean).join(' · ');
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-field p-3">
        <InitialAvatar name={contactLabel(contact)} className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{contactLabel(contact)}</p>
          {detail && <p className="truncate text-sm text-muted-foreground">{detail}</p>}
        </div>
        <Button type="button" variant="ghost" onClick={() => onChange(null)}>
          Trocar
        </Button>
      </div>
    );
  }

  if (value?.kind === 'new') {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="new-contact-name">Nome</Label>
            <Input
              id="new-contact-name"
              autoFocus={!value.name}
              value={value.name}
              onChange={(event) => onChange({ ...value, name: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-contact-phone">WhatsApp</Label>
            <Input
              id="new-contact-phone"
              inputMode="tel"
              autoFocus={!!value.name}
              placeholder="(11) 99999-9999"
              value={value.phone}
              onChange={(event) => onChange({ ...value, phone: event.target.value })}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Buscar um contato que já existe
        </button>
      </div>
    );
  }

  const contacts = result?.contacts ?? [];
  const pending = !result || result.query !== text;
  const looksLikePhone = text.replace(/\D/g, '').length >= 8;
  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nome, telefone ou e-mail"
          aria-label="Buscar contato"
          className="pl-11"
        />
        {pending && text && (
          <Loader2 className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>
      <ul className="-mx-2 mt-2 max-h-64 overflow-y-auto">
        {contacts.map((contact) => (
          <li key={contact.id}>
            <button
              type="button"
              onClick={() => onChange({ kind: 'existing', contact })}
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors outline-none hover:bg-field focus-visible:bg-field"
            >
              <InitialAvatar name={contactLabel(contact)} className="size-9" />
              <span className="min-w-0">
                <span className="block truncate text-sm text-foreground">{contactLabel(contact)}</span>
                {contact.name && contact.phone && (
                  <span className="block truncate text-sm text-muted-foreground">{formatPhone(contact.phone)}</span>
                )}
              </span>
            </button>
          </li>
        ))}
        {allowCreate && (
          <li>
            <button
              type="button"
              onClick={() =>
                onChange({ kind: 'new', name: looksLikePhone ? '' : text, phone: looksLikePhone ? text : '' })
              }
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left text-sm font-medium text-primary transition-colors outline-none hover:bg-field focus-visible:bg-field"
            >
              <span className="flex size-9 items-center justify-center">
                <UserPlus className="size-[18px]" />
              </span>
              {text ? `Criar contato “${text}”` : 'Criar contato'}
            </button>
          </li>
        )}
        {!allowCreate && !pending && contacts.length === 0 && (
          <li className="px-2 py-3 text-sm text-muted-foreground">Nenhum contato encontrado.</li>
        )}
      </ul>
    </div>
  );
}
