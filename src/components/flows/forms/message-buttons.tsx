'use client';

/** Buttons and quick replies of a message, and the window that edits one. */

import { useState } from 'react';
import { ChevronRight, ExternalLink, Plus, Trash2, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { BUTTON_TITLE, MAX_BUTTONS, newButton, validSite, type MessageButton, type QuickReply } from '@/lib/flows/message';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { FIELD } from '../comment-setup';
import { useFlowEditor } from '../flow-editor-state';
import { useNodeTitle } from '../node-text';
import { StepTarget, TARGET_ROW } from './step-target';

export const ADD =
  'border-input text-primary hover:border-primary flex h-10 w-full items-center justify-center gap-1.5 rounded-md border border-dashed bg-[var(--flow-card)] text-sm transition-colors';

export const clicksText = (count: number) => `${count.toLocaleString('pt-BR')} ${count === 1 ? 'clique' : 'cliques'}`;

/** Where the button leads, in a few words. */
function useDestination() {
  const { state, linkClicks } = useFlowEditor();
  const title = useNodeTitle();
  return (button: Pick<MessageButton, 'id' | 'next_node_key'> & Partial<MessageButton>) => {
    if (button.action === 'url') {
      const clicks = linkClicks.get(button.id);
      const site = validSite(button.url) ? new URL(button.url!.trim()).hostname.replace(/^www\./, '') : 'Falta o endereço do site';
      return clicks ? `${site} · ${clicksText(clicks)}` : site;
    }
    const target = state.nodes.find((node) => node.node_key === button.next_node_key);
    return target ? title(target) : 'Escolha o que acontece';
  };
}

function ButtonWindow({ name, button, step, onChange, onDelete, onDone, site }: {
  name: string;
  button: QuickReply & Partial<MessageButton>;
  step: string;
  onChange: (patch: Partial<MessageButton>) => void;
  onDelete: () => void;
  onDone: () => void;
  /** Undefined: this kind never opens a site. A text says why it cannot now. */
  site?: true | string;
}) {
  const { linkClicks } = useFlowEditor();
  const url = button.action === 'url';
  return (
    <>
      <h3 className="text-center text-[15px] font-semibold">{name}</h3>
      <div>
        <label htmlFor={`titulo-${button.id}`} className="mb-1.5 block text-[13px]">Texto</label>
        <div className="relative">
          <input
            id={`titulo-${button.id}`} autoFocus value={button.title} maxLength={BUTTON_TITLE} placeholder="Digite o texto"
            onChange={(e) => onChange({ title: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onDone()}
            className={cn(FIELD, 'h-10 pr-10')}
          />
          <span className="text-muted-foreground absolute top-1/2 right-3 -translate-y-1/2 text-xs tabular-nums">{BUTTON_TITLE - button.title.length}</span>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[13px]">Quando a pessoa tocar</p>
        {url ? (
          <div className="border-input rounded-md border p-3">
            <div className="mb-2 flex items-center gap-2.5 text-sm">
              <ExternalLink className="text-primary size-5" aria-hidden />
              <span className="flex-1">Abrir site</span>
              <button type="button" onClick={() => onChange({ action: 'step', url: '' })} aria-label="Escolher outro destino" title="Escolher outro destino" className="text-muted-foreground hover:text-foreground -m-2 flex size-9 items-center justify-center rounded-md"><X className="size-4" /></button>
            </div>
            <input
              value={button.url ?? ''} type="url" inputMode="url" placeholder="https://" aria-label="Endereço do site"
              onChange={(e) => onChange({ url: e.target.value })} className={cn(FIELD, 'h-10')}
              onBlur={(e) => {
                const text = e.target.value.trim();
                if (text && !/^[a-z]+:/i.test(text) && validSite(`https://${text}`)) onChange({ url: `https://${text}` });
              }}
            />
            <p className="text-muted-foreground mt-2 text-xs leading-relaxed">
              {linkClicks.has(button.id) ? `${clicksText(linkClicks.get(button.id)!)} até agora.` : 'Os cliques aparecem aqui e no bloco.'} O site abre fora da conversa e o fluxo não espera por ele.
            </p>
          </div>
        ) : (
          <StepTarget from={step} slot={`button:${button.id}`} value={button.next_node_key}>
            {site === true ? (
              <button type="button" className={TARGET_ROW} onClick={() => onChange({ action: 'url', next_node_key: '' })}>
                <ExternalLink className="text-primary size-5" aria-hidden /> Abrir site
              </button>
            ) : site && <p className="text-muted-foreground px-2.5 pb-1.5 text-xs leading-relaxed">{site}</p>}
          </StepTarget>
        )}
      </div>
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={onDelete} className="text-[var(--flow-no)] hover:bg-destructive/10 hover:text-[var(--flow-no)]"><Trash2 className="size-4" /> Excluir</Button>
        <Button size="sm" onClick={onDone}>Pronto</Button>
      </div>
    </>
  );
}

/** A button of the list, that opens its window beside the panel. */
function EditableButton({ open, onOpen, className, children, ...window }: Omit<React.ComponentProps<typeof ButtonWindow>, 'onDone'> & {
  open: boolean;
  onOpen: (open: boolean) => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger className={className}>{children}</PopoverTrigger>
      <PopoverContent side="right" align="start" sideOffset={14} className="max-h-(--available-height) w-[340px] max-w-[calc(100vw-1.5rem)] gap-4 overflow-y-auto rounded-xl">
        <ButtonWindow {...window} onDone={() => onOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

export function MessageButtons({ buttons, onChange, step }: { buttons: MessageButton[]; onChange: (buttons: MessageButton[]) => void; step: string }) {
  const { flow } = useFlowEditor();
  const describe = useDestination();
  const [open, setOpen] = useState<string | null>(null);
  const whatsapp = flow.channel !== 'instagram';
  const hasSite = buttons.some(({ action }) => action === 'url');
  return (
    <div className="flex flex-col gap-1.5">
      {buttons.map((button) => (
        <EditableButton
          key={button.id} name="Editar botão" button={button} step={step} open={open === button.id}
          onOpen={(next) => setOpen(next ? button.id : null)}
          onChange={(patch) => onChange(buttons.map((item) => (item.id === button.id ? { ...item, ...patch } : item)))}
          onDelete={() => { setOpen(null); onChange(buttons.filter(({ id }) => id !== button.id)); }}
          site={whatsapp && buttons.length > 1 ? 'No WhatsApp, o botão que abre um site precisa ser o único da mensagem.' : true}
          className="border-input hover:border-primary flex min-h-12 w-full items-center gap-2 rounded-md border bg-[var(--flow-card)] px-3 py-1.5 text-left transition-colors"
        >
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-sm font-medium', !button.title.trim() && 'text-muted-foreground')}>{button.title.trim() || 'Botão sem texto'}</span>
            <span className="text-muted-foreground block truncate text-xs">{describe(button)}</span>
          </span>
          <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
        </EditableButton>
      ))}
      {buttons.length < MAX_BUTTONS && !(whatsapp && hasSite) && (
        <button type="button" className={ADD} onClick={() => { const button = newButton(); onChange([...buttons, button]); setOpen(button.id); }}>
          <Plus className="size-4" /> Botão
        </button>
      )}
    </div>
  );
}

export function QuickReplies({ replies, onChange, step, max }: { replies: QuickReply[]; onChange: (replies: QuickReply[]) => void; step: string; max: number }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      {replies.map((reply) => (
        <EditableButton
          key={reply.id} name="Editar resposta rápida" button={reply} step={step} open={open === reply.id}
          onOpen={(next) => setOpen(next ? reply.id : null)}
          onChange={(patch) => onChange(replies.map((item) => (item.id === reply.id ? { ...item, ...patch } : item)))}
          onDelete={() => { setOpen(null); onChange(replies.filter(({ id }) => id !== reply.id)); }}
          className={cn('hover:border-primary h-9 max-w-full truncate rounded-full border bg-[var(--flow-card)] px-3.5 text-sm font-medium transition-colors', reply.title.trim() && reply.next_node_key ? 'border-input' : 'border-[var(--flow-no)]')}
        >
          {reply.title.trim() || 'Resposta sem texto'}
        </EditableButton>
      ))}
      {replies.length < max && (
        <button
          type="button" className="border-input text-primary hover:border-primary flex h-9 items-center gap-1.5 rounded-full border border-dashed px-3.5 text-sm transition-colors"
          onClick={() => { const { id, title, next_node_key } = newButton(); onChange([...replies, { id, title, next_node_key }]); setOpen(id); }}
        >
          <Plus className="size-4" /> Resposta rápida
        </button>
      )}
    </div>
  );
}
