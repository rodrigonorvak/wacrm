'use client';

/** The window "Iniciar automação quando…". */

import { useState } from 'react';
import { Search, UserRound } from 'lucide-react';

import { cn } from '@/lib/utils';
import { CONTACT_TRIGGERS } from '@/lib/flows/contact-trigger';
import { MAX_TRIGGERS, type TriggerId } from '@/lib/flows/triggers';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ChannelMark } from './channel-icons';
import { useFlowEditor } from './flow-editor-state';
import { TRIGGERS, TriggerMark, triggersOf, type Triggers } from './triggers';

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function TriggerPicker({ triggers }: { triggers: Triggers }) {
  return (
    <Dialog open={triggers.picking} onOpenChange={triggers.setPicking}>
      <DialogContent className="flex h-[min(640px,92dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl sm:rounded-xl sm:p-0">
        <PickerBody triggers={triggers} />
      </DialogContent>
    </Dialog>
  );
}

interface Category {
  id: string;
  name: string;
  about: string;
  icon: React.ReactNode;
  triggers: TriggerId[];
}

function PickerBody({ triggers: { list, add, picking } }: { triggers: Triggers }) {
  const { flow } = useFlowEditor();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState('channel');
  const instagram = flow.channel === 'instagram';
  const full = list.length >= MAX_TRIGGERS;
  const categories: Category[] = [
    {
      id: 'channel', name: instagram ? 'Instagram' : 'WhatsApp', triggers: triggersOf(flow.channel),
      about: instagram ? 'O que a pessoa faz no seu Instagram para o fluxo começar.' : 'O que a pessoa faz no WhatsApp para o fluxo começar.',
      icon: <ChannelMark channel={flow.channel} className="size-5" />,
    },
    {
      id: 'contact', name: 'Eventos de contato', triggers: CONTACT_TRIGGERS,
      about: 'O que muda no cadastro da pessoa, dentro do CRM, para o fluxo começar.',
      icon: <UserRound className="size-5 p-px" strokeWidth={1.8} aria-hidden />,
    },
  ];
  // The search looks in every category.
  const wanted = plain(search.trim());
  const shown = categories
    .map((category) => ({ ...category, triggers: category.triggers.filter((id) => plain(`${TRIGGERS[id].name} ${TRIGGERS[id].when}`).includes(wanted)) }))
    .filter((category) => (wanted ? category.triggers.length > 0 : category.id === open));
  return (
    <>
      <header className="border-border flex shrink-0 items-center gap-4 border-b py-4 pr-16 pl-6 max-sm:flex-col max-sm:items-stretch max-sm:gap-3 max-sm:pl-5">
        <DialogTitle className="flex-1 text-xl font-semibold">Iniciar automação quando…</DialogTitle>
        <label className="border-input focus-within:border-primary flex h-10 items-center gap-2 rounded-md border px-3 sm:w-64 max-sm:-mr-11">
          <Search className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar gatilho" aria-label="Buscar gatilho" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
      </header>
      <div className="flex min-h-0 flex-1 max-sm:flex-col">
        <nav aria-label="Categorias" className="border-border flex shrink-0 gap-1 border-r p-3 max-sm:border-r-0 max-sm:border-b max-sm:py-2 sm:w-56 sm:flex-col">
          {categories.map(({ id, name, icon }) => {
            const current = !wanted && id === open;
            return (
              <button
                key={id} type="button" aria-current={current || undefined}
                onClick={() => {
                  setOpen(id);
                  setSearch('');
                }}
                className={cn('flex h-10 items-center gap-2.5 rounded-md px-3 text-left text-sm transition-colors', current ? 'bg-muted font-medium' : 'hover:bg-muted/60')}
              >
                {icon} {name}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto px-6 py-5 max-sm:px-5">
          {full && <p className="text-muted-foreground mb-4 text-sm">Este fluxo já tem {MAX_TRIGGERS} gatilhos, que é o limite.</p>}
          {shown.map(({ id: category, name, about, triggers }) => (
            <section key={category} className="flow-in not-last:mb-7">
              <h3 className="text-base font-semibold">{name}</h3>
              <p className="text-muted-foreground mt-1 mb-4 text-sm">{about}</p>
              <ul className="flex flex-col gap-2.5">
                {triggers.map((id) => (
                  <li key={id}>
                    <button
                      type="button" disabled={full} // While the window closes, a second click would add it again.
                      onClick={() => picking && add(id)}
                      className={cn('border-input flex w-full items-center gap-4 rounded-lg border px-4 py-3.5 text-left transition-colors duration-150', full ? 'opacity-50' : 'hover:border-primary hover:bg-primary-soft/50')}
                    >
                      <TriggerMark type={id} channel={flow.channel} className="size-8" />
                      <span className="min-w-0">
                        <span className="text-muted-foreground block text-xs">{TRIGGERS[id].name}</span>
                        <span className="mt-0.5 block text-[15px] font-medium">{TRIGGERS[id].when}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {shown.length === 0 && <p className="text-muted-foreground py-10 text-center text-sm">Nenhum gatilho com “{search.trim()}”.</p>}
        </div>
      </div>
    </>
  );
}
