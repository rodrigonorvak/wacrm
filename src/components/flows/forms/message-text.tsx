'use client';

/** A text of the message, with emojis, data of the contact and what is left of the limit. */

import { useId, useRef, useState } from 'react';
import { Braces, Smile } from 'lucide-react';

import { cn } from '@/lib/utils';
import { actionsOf } from '@/lib/flows/actions';
import { PERSONAL } from '@/lib/flows/answers';
import { aiStepOf } from '@/lib/flows/logic';
import { messageOf } from '@/lib/flows/message';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FIELD } from '../comment-setup';
import { useFlowEditor } from '../flow-editor-state';

const EMOJIS = '😀 😃 😄 😁 😅 😂 🙂 😉 😊 😍 🥰 😘 😎 🤩 🥳 🤗 🤔 😮 😢 😭 🙏 👏 👍 👎 👋 🤝 💪 👇 👉 👆 ❤️ 💛 💚 💙 💜 🔥 ✨ ⭐ 🎉 🎁 🎓 📚 ✏️ 📝 📅 ⏰ 📍 📞 💬 📲 💻 📎 ✅ ❌ ⚠️ ❓ 💡 🚀 🏆 💰'.split(' ');
const TOOL = 'text-muted-foreground hover:text-foreground hover:bg-[var(--flow-block)] flex size-8 items-center justify-center rounded-md transition-colors';

/** Names given to what this flow finds out: answers, what the AI learned and what other systems returned. */
export function useAnswerNames(): string[] {
  const { state } = useFlowEditor();
  const names = state.nodes.flatMap(({ node_type, config }) => {
    switch (node_type) {
      case 'collect_input': return [String(config.var_key ?? '')];
      case 'message': return messageOf(config).blocks.map((block) => (block.kind === 'question' ? block.var_key : ''));
      case 'ai': return aiStepOf(config).collect.map((item) => item.var_key ?? '');
      case 'actions': return actionsOf(config).actions.flatMap((action) => (action.kind === 'webhook' ? action.save.map(({ var_key }) => var_key) : []));
      default: return [];
    }
  });
  return [...new Set(names.filter(Boolean))];
}

export function MessageText({ label, value, onChange, max, count = (text) => text.length, rows = 3, placeholder, single }: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  max: number;
  count?: (text: string) => number;
  rows?: number;
  placeholder?: string;
  single?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const { contactOptions } = useFlowEditor();
  const answers = useAnswerNames();
  const used = count(value);
  const [emojis, setEmojis] = useState(false);

  const insert = (piece: string) => {
    const field = box.current;
    const [from, to] = field ? [field.selectionStart, field.selectionEnd] : [value.length, value.length];
    onChange(value.slice(0, from) + piece + value.slice(to));
    // After the menu gives the focus back.
    setTimeout(() => {
      field?.focus();
      field?.setSelectionRange(from + piece.length, from + piece.length);
    }, 60);
  };

  return (
    <div className="focus-within:border-primary border-input rounded-md border bg-[var(--flow-card)] transition-colors">
      <label htmlFor={id} className="sr-only">{label}</label>
      <textarea
        ref={box} id={id} value={value} rows={single ? 1 : rows} placeholder={placeholder}
        onChange={(e) => onChange(single ? e.target.value.replace(/\n/g, ' ') : e.target.value)}
        className={cn(FIELD, 'field-sizing-content block max-h-72 resize-none border-0 bg-transparent py-2.5 leading-relaxed')}
      />
      <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
        <Popover open={emojis} onOpenChange={setEmojis}>
          <PopoverTrigger aria-label="Emojis" title="Emojis" className={TOOL}><Smile className="size-[18px]" /></PopoverTrigger>
          <PopoverContent align="start" className="grid w-[292px] grid-cols-8 gap-0.5 rounded-xl p-2">
            {EMOJIS.map((emoji) => (
              <button key={emoji} type="button" onClick={() => { setEmojis(false); insert(emoji); }} aria-label={`Inserir ${emoji}`} className="hover:bg-muted flex size-8 items-center justify-center rounded-md text-lg">{emoji}</button>
            ))}
          </PopoverContent>
        </Popover>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Dados do contato" title="Dados do contato" className={TOOL}><Braces className="size-[18px]" /></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-60 overflow-y-auto">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Contato</DropdownMenuLabel>
              {PERSONAL.map(({ token, label: name }) => <DropdownMenuItem key={token} onClick={() => insert(`{{${token}}}`)}>{name}</DropdownMenuItem>)}
            </DropdownMenuGroup>
            {contactOptions.fields.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Campos do usuário</DropdownMenuLabel>
                  {contactOptions.fields.map(({ id: key, name }) => <DropdownMenuItem key={key} onClick={() => insert(`{{campo: ${name}}}`)}>{name}</DropdownMenuItem>)}
                </DropdownMenuGroup>
              </>
            )}
            {answers.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Respostas deste fluxo</DropdownMenuLabel>
                  {answers.map((name) => <DropdownMenuItem key={name} onClick={() => insert(`{{vars.${name}}}`)}>{name}</DropdownMenuItem>)}
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className={cn('ml-auto pr-1.5 text-xs tabular-nums', used > max ? 'font-medium text-[var(--flow-no)]' : 'text-muted-foreground')}>{(max - used).toLocaleString('pt-BR')}</span>
      </div>
    </div>
  );
}
