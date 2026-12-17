'use client';

import { useState, type ReactNode } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * A list whose names are edited in place, with a line to add another.
 * Shared by the contact tags and the custom fields.
 */
export function NameList<T extends { id: string }>({
  items,
  nameOf,
  loading,
  empty,
  placeholder,
  leading,
  newLeading,
  onCreate,
  onRename,
  onDelete,
}: {
  items: T[];
  nameOf: (item: T) => string;
  loading: boolean;
  empty: string;
  placeholder: string;
  leading?: (item: T) => ReactNode;
  newLeading?: ReactNode;
  /** Each one resolves to false when nothing was saved. */
  onCreate: (name: string) => Promise<boolean>;
  onRename: (item: T, name: string) => Promise<boolean>;
  onDelete: (item: T) => void;
}) {
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  async function create() {
    if (!name.trim() || creating) return;
    setCreating(true);
    const saved = await onCreate(name.trim());
    setCreating(false);
    if (saved) setName('');
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {newLeading}
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            void create();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        <Button type="button" size="lg" disabled={creating || !name.trim()} onClick={() => void create()}>
          {creating && <Loader2 className="size-4 animate-spin" />}
          Criar
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="crm-skeleton h-10 rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="-mx-2">
          {items.map((item) => (
            <NameRow
              // A saved rename arrives as a new name: start the line over from it.
              key={`${item.id}-${nameOf(item)}`}
              name={nameOf(item)}
              leading={leading?.(item)}
              onRename={(next) => onRename(item, next)}
              onDelete={() => onDelete(item)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function NameRow({
  name,
  leading,
  onRename,
  onDelete,
}: {
  name: string;
  leading?: ReactNode;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [text, setText] = useState(name);
  async function commit() {
    const next = text.trim();
    if (!next || next === name || !(await onRename(next))) setText(name);
  }
  return (
    <li className="group flex items-center gap-1 rounded-2xl pl-2 transition-colors focus-within:bg-field hover:bg-field">
      {leading}
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        aria-label={`Renomear ${name}`}
        className="h-11 min-w-0 flex-1 truncate bg-transparent px-2 text-sm text-foreground outline-none max-sm:text-base"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onDelete}
        aria-label={`Excluir ${name}`}
        className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive max-lg:opacity-100"
      >
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
}
