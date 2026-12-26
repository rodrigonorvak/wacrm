'use client';

/** The window to choose something from a long list: categories on the side and a search over all of them. */

import { useState } from 'react';
import { Search } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface PickerItem {
  id: string;
  title: string;
  icon: React.ReactNode;
  /** Small text above or under the title. */
  over?: string;
  under?: string;
}
export interface PickerCategory { id: string; name: string; about: string; icon: React.ReactNode; items: PickerItem[] }

interface Props {
  title: string;
  search: string;
  categories: PickerCategory[];
  onPick: (id: string) => void;
  /** Why nothing more can be added. */
  full?: string;
}

export function PickerWindow({ open, onOpenChange, ...props }: Props & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(640px,92dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl sm:rounded-xl sm:p-0">
        {/* While the window closes, a second click would add it again. */}
        <Body {...props} onPick={(id) => open && props.onPick(id)} />
      </DialogContent>
    </Dialog>
  );
}

function Body({ title, search: hint, categories, onPick, full }: Props) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(categories[0]?.id);
  // The search looks in every category.
  const wanted = plain(search.trim());
  const shown = categories
    .map((category) => ({ ...category, items: category.items.filter((item) => plain(`${item.over ?? ''} ${item.title} ${item.under ?? ''}`).includes(wanted)) }))
    .filter((category) => (wanted ? category.items.length > 0 : category.id === open));
  return (
    <>
      <header className="border-border flex shrink-0 items-center gap-4 border-b py-4 pr-16 pl-6 max-sm:flex-col max-sm:items-stretch max-sm:gap-3 max-sm:pl-5">
        <DialogTitle className="flex-1 text-xl font-semibold">{title}</DialogTitle>
        <label className="border-input focus-within:border-primary flex h-10 items-center gap-2 rounded-md border px-3 sm:w-64 max-sm:-mr-11">
          <Search className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={hint} aria-label={hint} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
      </header>
      <div className="flex min-h-0 flex-1 max-sm:flex-col">
        <nav aria-label="Categorias" className="border-border flex shrink-0 gap-1 border-r p-3 max-sm:overflow-x-auto max-sm:border-r-0 max-sm:border-b max-sm:py-2 sm:w-56 sm:flex-col">
          {categories.map(({ id, name, icon }) => {
            const current = !wanted && id === open;
            return (
              <button
                key={id} type="button" aria-current={current || undefined}
                onClick={() => {
                  setOpen(id);
                  setSearch('');
                }}
                className={cn('flex h-10 shrink-0 items-center gap-2.5 rounded-md px-3 text-left text-sm whitespace-nowrap transition-colors', current ? 'bg-muted font-medium' : 'hover:bg-muted/60')}
              >
                {icon} {name}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5 max-sm:px-5">
          {full && <p className="text-muted-foreground mb-4 text-sm">{full}</p>}
          {shown.map(({ id: category, name, about, items }) => (
            <section key={category} className="flow-in not-last:mb-7">
              <h3 className="text-base font-semibold">{name}</h3>
              <p className="text-muted-foreground mt-1 mb-4 text-sm">{about}</p>
              <ul className="flex flex-col gap-2.5">
                {items.map(({ id, title: label, over, under, icon }) => (
                  <li key={id}>
                    <button
                      type="button" disabled={Boolean(full)} onClick={() => onPick(id)}
                      className={cn('border-input flex w-full items-center gap-4 rounded-lg border px-4 py-3.5 text-left transition-colors duration-150', full ? 'opacity-50' : 'hover:border-primary hover:bg-primary-soft/50')}
                    >
                      {icon}
                      <span className="min-w-0">
                        {over && <span className="text-muted-foreground mb-0.5 block text-xs">{over}</span>}
                        <span className="block text-[15px] font-medium">{label}</span>
                        {under && <span className="text-muted-foreground mt-0.5 block text-[13px]">{under}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {shown.length === 0 && <p className="text-muted-foreground py-10 text-center text-sm">Nada encontrado com “{search.trim()}”.</p>}
        </div>
      </div>
    </>
  );
}

/** The drawing beside an item that does not come from a channel. */
export const PickerIcon = ({ icon: Icon, color }: { icon: React.ElementType; color?: string }) => (
  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--flow-tabs)]">
    <Icon className="size-[18px]" strokeWidth={1.9} style={{ color }} aria-hidden />
  </span>
);
