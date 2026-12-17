'use client';

import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Tag } from '@/types';
import { NameList } from './name-list';

const COLORS = [
  ['Verde', '#10b981'],
  ['Ciano', '#06b6d4'],
  ['Azul', '#3b82f6'],
  ['Violeta', '#8b5cf6'],
  ['Rosa', '#ec4899'],
  ['Vermelho', '#ef4444'],
  ['Laranja', '#f97316'],
  ['Âmbar', '#f59e0b'],
] as const;

/** Create, rename, recolor and delete the contact tags. */
export function TagsManager({
  open,
  onOpenChange,
  tags,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tags: Tag[];
  onChanged: () => Promise<void> | void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const [color, setColor] = useState<string>(COLORS[0][1]);

  const taken = (name: string, exceptId?: string) => {
    const clash = tags.some((tag) => tag.id !== exceptId && tag.name.toLowerCase() === name.toLowerCase());
    if (clash) toast.error(`Já existe a etiqueta ${name}.`);
    return clash;
  };

  async function update(tag: Tag, change: Partial<Pick<Tag, 'name' | 'color'>>) {
    const { error } = await supabase.from('tags').update(change).eq('id', tag.id);
    if (error) {
      toast.error('Não foi possível salvar a etiqueta.');
      return false;
    }
    await onChanged();
    return true;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Etiquetas dos contatos</DialogTitle>
        </DialogHeader>
        <NameList
          items={tags}
          loading={false}
          nameOf={(tag) => tag.name}
          empty="Nenhuma etiqueta ainda."
          placeholder="Nova etiqueta"
          newLeading={<ColorDot value={color} onChange={setColor} />}
          leading={(tag) => <ColorDot value={tag.color} onChange={(next) => void update(tag, { color: next })} />}
          onCreate={async (name) => {
            if (!user || !accountId || taken(name)) return false;
            const { error } = await supabase
              .from('tags')
              .insert({ user_id: user.id, account_id: accountId, name, color });
            if (error) {
              toast.error('Não foi possível criar a etiqueta.');
              return false;
            }
            await onChanged();
            return true;
          }}
          onRename={async (tag, name) => !taken(name, tag.id) && update(tag, { name })}
          onDelete={async (tag) => {
            const ok = await confirmAction({
              title: `Excluir a etiqueta ${tag.name}?`,
              description: 'Ela sai de todos os contatos. Não dá para desfazer.',
              confirmLabel: 'Excluir',
              destructive: true,
            });
            if (!ok) return;
            const { error } = await supabase.from('tags').delete().eq('id', tag.id);
            if (error) toast.error('Não foi possível excluir a etiqueta.');
            else await onChanged();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function ColorDot({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Escolher a cor"
        className="flex size-9 shrink-0 items-center justify-center rounded-full outline-none hover:bg-field focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <span className="size-3.5 rounded-full" style={{ backgroundColor: value }} />
      </PopoverTrigger>
      <PopoverContent align="start" className="grid w-auto grid-cols-4 gap-2 p-3">
        {COLORS.map(([name, color]) => (
          <button
            key={color}
            type="button"
            aria-label={name}
            aria-pressed={color === value.toLowerCase()}
            onClick={() => {
              onChange(color);
              setOpen(false);
            }}
            className="flex size-8 items-center justify-center rounded-full text-white outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring/60"
            style={{ backgroundColor: color }}
          >
            {color === value.toLowerCase() && <Check className="size-4" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
