'use client';

/** The message step: a list of contents, each one edited in place. */

import { useId, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, ChevronDown, Clock, Copy, FileText, Film, GalleryHorizontal, ImageIcon, Loader2, MessageCircleQuestion, Mic, Plus, RectangleHorizontal, Trash2, Type, Upload, X, type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { SYSTEM_FIELDS } from '@/lib/flows/contact-trigger';
import {
  ANSWERS, BUTTON_TITLE, MAX_BLOCKS, MAX_CARDS, MAX_DELAY_SECONDS, MAX_RETRIES, buttonsOf, fileRules, messageOf, newBlock, newCard, newId, textLimit, waitsForChoice, withFreshIds,
  type AnswerKind, type BlockKind, type CardsBlock, type DelayBlock, type FileBlock, type FileKind, type MessageBlock, type MessageCard, type MessageNodeConfig, type QuestionBlock, type TextBlock,
} from '@/lib/flows/message';
import type { WaitUnit } from '@/lib/flows/types';
import { INSTAGRAM_MAX_OPTIONS } from '@/lib/instagram/constants';
import { MEDIA_MAX_BYTES_BY_KIND, uploadAccountMedia } from '@/lib/storage/upload-media';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FIELD } from '../comment-setup';
import { useFlowEditor } from '../flow-editor-state';
import type { BuilderNode } from '../shared';
import { ADD, MessageButtons, QuickReplies } from './message-buttons';
import { MessageText } from './message-text';
import { StepTarget } from './step-target';

export const CONTENT: Record<BlockKind, { label: string; icon: LucideIcon }> = {
  text: { label: 'Texto', icon: Type },
  image: { label: 'Imagem', icon: ImageIcon },
  card: { label: 'Cartão', icon: RectangleHorizontal },
  gallery: { label: 'Galeria', icon: GalleryHorizontal },
  audio: { label: 'Áudio', icon: Mic },
  video: { label: 'Vídeo', icon: Film },
  document: { label: 'Arquivo', icon: FileText },
  question: { label: 'Coleta de dados', icon: MessageCircleQuestion },
  delay: { label: 'Atraso', icon: Clock },
};
const KINDS = Object.keys(CONTENT) as BlockKind[];

/** Choices that are few and short. */
function Choose<T extends string>({ label, value, options, onChange, className }: {
  label: string; value: T; options: [T, string][]; onChange: (value: T) => void; className?: string;
}) {
  return (
    <div className={cn('min-w-0 flex-1', className)}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger size="sm" aria-label={label} className="border-input w-full data-[size=sm]:h-10 data-[size=sm]:rounded-md bg-[var(--flow-card)]">
          <SelectValue>{(key: string) => options.find(([id]) => id === key)?.[1] ?? 'Item apagado'}</SelectValue>
        </SelectTrigger>
        <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => <p className="mb-1.5 text-[13px]">{children}</p>;

function useUpload(kind: FileKind, onDone: (url: string, name: string) => void) {
  const { flow } = useFlowEditor();
  const [busy, setBusy] = useState(false);
  const { allowed, hint } = fileRules(flow.channel, kind);
  const send = async (file: File) => {
    if (!allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? '')) return void toast.error(hint);
    const limit = MEDIA_MAX_BYTES_BY_KIND[kind];
    if (file.size > limit) return void toast.error(`O arquivo tem ${(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB. O limite é ${limit / 1024 / 1024} MB.`);
    setBusy(true);
    try {
      onDone((await uploadAccountMedia('flow-media', file)).publicUrl, file.name);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível enviar o arquivo.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, send, hint, accept: allowed.map((ext) => `.${ext}`).join(',') };
}

/** Click or drop. With a file, shows it. */
function FilePicker({ kind, url, name, onChange, wide }: {
  kind: FileKind; url: string; name?: string; onChange: (url: string, name: string) => void; wide?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { busy, send, hint, accept } = useUpload(kind, onChange);
  const [over, setOver] = useState(false);
  const Icon = CONTENT[kind].icon;
  return (
    <div>
      {url ? (
        <div className="relative overflow-hidden rounded-md bg-[var(--flow-card)]">
          {kind === 'image' && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className={cn('w-full', wide ? 'aspect-video object-cover' : 'max-h-72 object-contain')} />
          )}
          {kind === 'video' && <video src={url} controls preload="metadata" className="max-h-72 w-full" />}
          {kind === 'audio' && <audio src={url} controls preload="metadata" className="w-full p-2 pr-11" />}
          {kind === 'document' && (
            <a href={url} target="_blank" rel="noreferrer" className="hover:text-primary flex items-center gap-2.5 py-3 pr-12 pl-3 text-sm">
              <FileText className="size-5 shrink-0" aria-hidden /><span className="truncate">{name || 'Arquivo'}</span>
            </a>
          )}
          <button type="button" onClick={() => onChange('', '')} aria-label="Tirar o arquivo" title="Tirar o arquivo" className="absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"><X className="size-4" /></button>
        </div>
      ) : (
        <button
          type="button" disabled={busy} onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const file = e.dataTransfer.files[0]; if (file && !busy) void send(file); }}
          className={cn('border-input hover:border-primary flex w-full flex-col items-center justify-center gap-1.5 rounded-md border border-dashed bg-[var(--flow-card)] px-4 text-sm transition-colors', wide ? 'aspect-video' : 'min-h-24 py-4', over && 'border-primary')}
        >
          {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : wide ? <Icon className="size-5" aria-hidden /> : <Upload className="size-5" aria-hidden />}
          {busy ? 'Enviando…' : `Escolher ${{ image: 'imagem', video: 'vídeo', audio: 'áudio', document: 'arquivo' }[kind]}`}
          <span className="text-muted-foreground text-xs">{hint}</span>
        </button>
      )}
      <input
        ref={input} type="file" accept={accept} className="hidden" aria-label={CONTENT[kind].label}
        onChange={(e) => { const file = e.target.files?.[0]; if (file) void send(file); e.target.value = ''; }}
      />
    </div>
  );
}

/** A file finishes uploading after other edits, so what it changes is read at that moment. */
type Change<T> = (patch: Partial<T> | ((now: T) => Partial<T>)) => void;
interface EditorProps<T> { block: T; step: string; onChange: Change<T> }

function TextEditor({ block, step, onChange }: EditorProps<TextBlock>) {
  const { flow } = useFlowEditor();
  const buttons = buttonsOf(block);
  return (
    <div className="flex flex-col gap-2">
      <MessageText label="Texto da mensagem" value={block.text} onChange={(text) => onChange({ text })} placeholder="Escreva a mensagem" {...textLimit(flow.channel, buttons.length > 0)} />
      <MessageButtons buttons={buttons} step={step} onChange={(next) => onChange({ buttons: next })} />
    </div>
  );
}

function FileEditor({ block, onChange }: EditorProps<FileBlock>) {
  const { flow } = useFlowEditor();
  return (
    <div className="flex flex-col gap-2">
      <FilePicker kind={block.kind} url={block.url} name={block.filename} onChange={(url, filename) => onChange({ url, filename })} />
      {flow.channel !== 'instagram' && block.kind !== 'audio' && (
        <MessageText label="Legenda" value={block.caption ?? ''} onChange={(caption) => onChange({ caption })} max={1024} rows={1} placeholder="Legenda, se quiser" />
      )}
    </div>
  );
}

function CardEditor({ card, step, onChange }: { card: MessageCard; step: string; onChange: (patch: Partial<MessageCard>) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <FilePicker kind="image" wide url={card.image} onChange={(image) => onChange({ image })} />
      <MessageText single label="Título" value={card.title} onChange={(title) => onChange({ title })} max={80} placeholder="Título" />
      <MessageText single label="Descrição" value={card.subtitle} onChange={(subtitle) => onChange({ subtitle })} max={80} placeholder="Descrição, se quiser" />
      <MessageButtons buttons={card.buttons} step={step} onChange={(buttons) => onChange({ buttons })} />
    </div>
  );
}

function CardsEditor({ block, step, onChange }: EditorProps<CardsBlock>) {
  const { flow } = useFlowEditor();
  const [chosen, setChosen] = useState(0);
  const { cards } = block;
  const at = Math.min(chosen, cards.length - 1);
  const id = cards[at]?.id;
  const edit = (patch: Partial<MessageCard>) => onChange((now) => ({ cards: now.cards.map((card) => (card.id === id ? { ...card, ...patch } : card)) }));
  const move = (by: number) => {
    const next = [...cards];
    [next[at], next[at + by]] = [next[at + by], next[at]];
    onChange({ cards: next });
    setChosen(at + by);
  };
  if (!cards[at]) return null;
  if (block.kind === 'card') return <CardEditor card={cards[0]} step={step} onChange={edit} />;
  return (
    <div className="flex flex-col gap-2.5">
      {flow.channel !== 'instagram' && (
        <MessageText label="Texto acima da galeria" value={block.text ?? ''} onChange={(text) => onChange({ text })} max={1024} rows={2} placeholder="Texto acima da galeria" />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {cards.map((card, i) => (
          <button
            key={card.id} type="button" aria-label={`Cartão ${i + 1}`} aria-pressed={i === at} onClick={() => setChosen(i)}
            className={cn('size-9 rounded-md border text-sm tabular-nums transition-colors', i === at ? 'border-primary bg-primary-soft text-primary font-semibold' : 'border-input hover:border-primary bg-[var(--flow-card)]')}
          >
            {i + 1}
          </button>
        ))}
        {cards.length < MAX_CARDS && (
          <button type="button" aria-label="Adicionar cartão" title="Adicionar cartão" onClick={() => { onChange({ cards: [...cards, newCard()] }); setChosen(cards.length); }} className="border-input text-primary hover:border-primary flex size-9 items-center justify-center rounded-md border border-dashed"><Plus className="size-4" /></button>
        )}
      </div>
      <CardEditor key={cards[at].id} card={cards[at]} step={step} onChange={edit} />
      <div className="flex items-center justify-between text-[13px]">
        <span className="flex gap-3">
          <button type="button" disabled={at === 0} onClick={() => move(-1)} className="hover:text-primary min-h-9 disabled:opacity-40">Mover para trás</button>
          <button type="button" disabled={at === cards.length - 1} onClick={() => move(1)} className="hover:text-primary min-h-9 disabled:opacity-40">Mover para frente</button>
        </span>
        {cards.length > 2 && <button type="button" onClick={() => { onChange({ cards: cards.filter((_, i) => i !== at) }); setChosen(Math.max(0, at - 1)); }} className="min-h-9 text-[var(--flow-no)] hover:underline">Excluir cartão</button>}
      </div>
    </div>
  );
}

const DelayEditor = ({ block, onChange }: EditorProps<DelayBlock>) => (
  <div className="flex items-center gap-2.5 text-sm">
    Esperar
    <Choose
      label="Segundos" value={String(block.seconds)} className="w-20 flex-none" onChange={(value) => onChange({ seconds: Number(value) })}
      options={Array.from({ length: MAX_DELAY_SECONDS }, (_, i) => [String(i + 1), String(i + 1)])}
    />
    {block.seconds === 1 ? 'segundo' : 'segundos'} antes de continuar
  </div>
);

const UNITS: [WaitUnit, string][] = [['minutes', 'minutos'], ['hours', 'horas'], ['days', 'dias']];

function QuestionEditor({ block, step, onChange }: EditorProps<QuestionBlock>) {
  const { flow, contactOptions } = useFlowEditor();
  const [more, setMore] = useState(false);
  const id = useId();
  const instagram = flow.channel === 'instagram';
  const choice = block.answer === 'choice';
  const max = instagram ? INSTAGRAM_MAX_OPTIONS : 10;
  const fields: [string, string][] = [
    ['', 'Não salvar no contato'],
    // On WhatsApp the phone is the address of the conversation itself.
    ...Object.entries(SYSTEM_FIELDS).filter(([key]) => instagram || key !== 'phone').map(([key, name]): [string, string] => [`system:${key}`, name]),
    ...contactOptions.fields.map(({ id: key, name }): [string, string] => [`custom:${key}`, name]),
  ];
  const saved = block.save_to ? `${block.save_to.type}:${block.save_to.key}` : '';
  const setOption = (key: string, title: string) => onChange({ options: block.options.map((item) => (item.id === key ? { ...item, title } : item)) });
  return (
    <div className="flex flex-col gap-3">
      <MessageText label="Pergunta" value={block.text} onChange={(text) => onChange({ text })} rows={2} placeholder="Escreva a pergunta" {...textLimit(flow.channel, choice && !instagram)} />
      <div>
        <Label>Tipo da resposta</Label>
        <Choose<AnswerKind>
          label="Tipo da resposta" value={block.answer} options={(Object.keys(ANSWERS) as AnswerKind[]).map((kind) => [kind, ANSWERS[kind].label])}
          onChange={(answer) => onChange({ answer, ...(answer === 'choice' && !block.options.length ? { options: [{ id: newId(), title: '' }, { id: newId(), title: '' }] } : {}) })}
        />
      </div>
      {choice && (
        <div className="flex flex-col gap-1.5">
          {block.options.map((option, i) => (
            <div key={option.id} className="relative">
              <input value={option.title} maxLength={BUTTON_TITLE} placeholder={`Opção ${i + 1}`} aria-label={`Opção ${i + 1}`} onChange={(e) => setOption(option.id, e.target.value)} className={cn(FIELD, 'h-10 pr-11')} />
              <button type="button" aria-label={`Excluir a opção ${i + 1}`} onClick={() => onChange({ options: block.options.filter(({ id: key }) => key !== option.id) })} className="text-muted-foreground hover:text-foreground absolute top-0.5 right-0.5 flex size-9 items-center justify-center"><X className="size-4" /></button>
            </div>
          ))}
          {block.options.length < max && <button type="button" className={ADD} onClick={() => onChange({ options: [...block.options, { id: newId(), title: '' }] })}><Plus className="size-4" /> Opção</button>}
        </div>
      )}
      <div>
        <Label>Salvar a resposta em</Label>
        <Choose
          label="Salvar a resposta em" value={saved} options={fields}
          onChange={(value) => {
            const [type, key] = value.split(':');
            onChange({ save_to: value ? { type, key } as QuestionBlock['save_to'] : null });
          }}
        />
      </div>
      <div>
        <Label>Se não responder em</Label>
        <div className="mb-2 flex gap-2">
          <input
            type="number" min={1} max={999} value={block.timeout.amount || ''} aria-label="Prazo" className={cn(FIELD, 'h-10 w-24')}
            onChange={(e) => onChange({ timeout: { ...block.timeout, amount: Number(e.target.value) } })}
          />
          <Choose label="Unidade do prazo" value={block.timeout.unit} options={UNITS} onChange={(unit) => onChange({ timeout: { ...block.timeout, unit } })} />
        </div>
        <NoAnswer block={block} step={step} />
      </div>
      <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="text-primary flex min-h-9 items-center gap-1 self-start text-sm">
        Mais opções <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} aria-hidden />
      </button>
      {more && (
        <div className="flow-in flex flex-col gap-3">
          <div>
            <Label>Quando a resposta for válida</Label>
            <div className="flex flex-col gap-1.5">
              {block.actions.map((action, i) => {
                const set = (patch: Partial<typeof action>) => onChange({ actions: block.actions.map((item, j) => (j === i ? { ...item, ...patch } : item)) });
                return (
                  <div key={i} className="flex items-center gap-1.5">
                    <Choose label="Ação" value={action.mode} options={[['add', 'Pôr etiqueta'], ['remove', 'Tirar etiqueta']]} onChange={(mode) => set({ mode })} className="w-36 flex-none" />
                    <Choose label="Etiqueta" value={action.tag_id} options={[['', 'Escolha'], ...contactOptions.tags.map(({ id: key, name }): [string, string] => [key, name])]} onChange={(tag_id) => set({ tag_id })} />
                    <button type="button" aria-label="Excluir ação" onClick={() => onChange({ actions: block.actions.filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-foreground flex size-9 shrink-0 items-center justify-center"><X className="size-4" /></button>
                  </div>
                );
              })}
              {contactOptions.tags.length > 0
                ? <button type="button" className={ADD} onClick={() => onChange({ actions: [...block.actions, { mode: 'add', tag_id: '' }] })}><Plus className="size-4" /> Etiqueta</button>
                : <p className="text-muted-foreground text-xs">A empresa ainda não tem etiquetas. <a href="/contacts" target="_blank" rel="noreferrer" className="text-primary hover:underline">Criar em Contatos</a></p>}
            </div>
          </div>
          {block.answer !== 'text' && (
            <>
              <div>
                <Label>Repetir a pergunta se a resposta não servir</Label>
                <Choose
                  label="Repetições" value={String(block.retries)} onChange={(value) => onChange({ retries: Number(value) })}
                  options={Array.from({ length: MAX_RETRIES + 1 }, (_, i) => [String(i), i === 0 ? 'Não repetir' : i === 1 ? '1 vez' : `${i} vezes`])}
                />
                <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">Depois disso, segue o caminho de quem não respondeu. Sem esse caminho, a conversa passa para a equipe.</p>
              </div>
              <div>
                <Label>O que dizer nesse caso</Label>
                <MessageText label="Texto de erro" value={block.error_text} onChange={(error_text) => onChange({ error_text })} rows={1} placeholder={ANSWERS[block.answer].error} {...textLimit(flow.channel, choice && !instagram)} />
              </div>
            </>
          )}
          <div>
            <label htmlFor={id} className="mb-1.5 block text-[13px]">Nome da resposta</label>
            <input
              id={id} value={block.var_key} placeholder="curso_escolhido" className={cn(FIELD, 'h-10')}
              onChange={(e) => onChange({ var_key: e.target.value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^\d+/, '') })}
            />
            <p className="text-muted-foreground mt-1.5 text-xs leading-relaxed">Para usar a resposta em textos e condições deste fluxo.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function NoAnswer({ block, step }: { block: QuestionBlock; step: string }) {
  const { state } = useFlowEditor();
  const [open, setOpen] = useState(false);
  const exists = state.nodes.some((node) => node.node_key === block.no_answer_next);
  if (exists || open) return <StepTarget from={step} slot={`none:${block.id}`} value={block.no_answer_next} />;
  return <button type="button" className={ADD} onClick={() => setOpen(true)}>Escolher o que acontece</button>;
}

function BlockEditor({ block, step, onChange }: EditorProps<MessageBlock>) {
  const props = { step, onChange: onChange as never };
  switch (block.kind) {
    case 'text': return <TextEditor block={block} {...props} />;
    case 'delay': return <DelayEditor block={block} {...props} />;
    case 'question': return <QuestionEditor block={block} {...props} />;
    case 'card': case 'gallery': return <CardsEditor block={block} {...props} />;
    default: return <FileEditor block={block} {...props} />;
  }
}

const TOOL = 'text-muted-foreground hover:text-foreground flex size-8 items-center justify-center rounded-md hover:bg-[var(--flow-card)] disabled:opacity-30 [&_svg]:size-4';

export function MessageForm({ node }: { node: BuilderNode }) {
  const { flow, issues, setState } = useFlowEditor();
  const config = messageOf(node.config);
  const { blocks, quick_replies: replies } = config;
  const instagram = flow.channel === 'instagram';
  const step = node.node_key;
  const list = useRef<HTMLDivElement>(null);
  // Just created: what is missing shows once the person moves on.
  const [fresh, setFresh] = useState(() => {
    const [only] = blocks;
    return blocks.length === 1 && only.kind === 'text' && !only.text && !only.buttons.length ? only.id : null;
  });
  const change = (edit: (now: MessageNodeConfig) => Partial<MessageNodeConfig>) => setState((s) => ({
    ...s,
    nodes: s.nodes.map((item) => (item.node_key === step ? { ...item, config: { ...item.config, ...edit(messageOf(item.config)) } } : item)),
  }));
  const setBlocks = (next: MessageBlock[]) => change(() => ({ blocks: next }));
  const setBlock = (id: string): Change<MessageBlock> => (patch) => change((now) => ({
    blocks: now.blocks.map((item) => (item.id === id ? { ...item, ...(typeof patch === 'function' ? patch(item) : patch) } as MessageBlock : item)),
  }));

  const move = (from: number, to: number) => {
    const next = [...blocks];
    next.splice(to, 0, ...next.splice(from, 1));
    setBlocks(next);
  };
  const add = (kind: BlockKind) => {
    const block = newBlock(kind);
    setBlocks([...blocks, block]);
    setFresh(block.id);
    requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const copy = (i: number) => {
    const [fresh] = messageOf(withFreshIds({ blocks: [blocks[i]] })).blocks;
    setBlocks([...blocks.slice(0, i + 1), fresh, ...blocks.slice(i + 1)]);
  };
  const last = blocks.at(-1);
  const canReply = instagram && last?.kind === 'text' && buttonsOf(last).length === 0;
  const mine = issues.filter((issue) => issue.node_key === step && issue.severity === 'error');
  const problemsOf = (i: number) => mine.filter(({ field }) => field === `blocks.${i}` || field?.startsWith(`blocks.${i}.`));
  const general = mine.filter(({ field }) => !field?.startsWith('blocks.') && field !== 'quick_replies');

  return (
    <div className="flex flex-col gap-3">
      <div ref={list} className="flex flex-col gap-3">
        {blocks.map((block, i) => {
          const { label, icon: Icon } = CONTENT[block.kind];
          return (
            <section
              key={block.id} aria-label={label}
              onBlur={(e) => { if (fresh === block.id && !e.currentTarget.contains(e.relatedTarget)) setFresh(null); }}
              className="flow-in rounded-lg bg-[var(--flow-block)] p-3 pt-1.5"
            >
              <header className="mb-1 flex items-center">
                <Icon className="text-muted-foreground mr-2 size-4" aria-hidden />
                <h3 className="flex-1 text-[13px] font-medium">{label}</h3>
                <button type="button" className={TOOL} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Subir" title="Subir"><ArrowUp /></button>
                <button type="button" className={TOOL} disabled={i === blocks.length - 1} onClick={() => move(i, i + 1)} aria-label="Descer" title="Descer"><ArrowDown /></button>
                <button type="button" className={TOOL} disabled={blocks.length >= MAX_BLOCKS} onClick={() => copy(i)} aria-label="Duplicar" title="Duplicar"><Copy /></button>
                <button type="button" className={TOOL} onClick={() => setBlocks(blocks.filter((_, j) => j !== i))} aria-label="Excluir" title="Excluir"><Trash2 /></button>
              </header>
              <BlockEditor block={block} step={step} onChange={setBlock(block.id)} />
              {fresh !== block.id && <Problems list={problemsOf(i)} />}
            </section>
          );
        })}
      </div>

      {(canReply || replies.length > 0) && (
        <div>
          <QuickReplies replies={replies} step={step} max={INSTAGRAM_MAX_OPTIONS} onChange={(quick_replies) => change(() => ({ quick_replies }))} />
          <Problems list={mine.filter(({ field }) => field === 'quick_replies')} />
        </div>
      )}

      {blocks.length < MAX_BLOCKS && (
        <div className="grid grid-cols-3 gap-2">
          {KINDS.map((kind) => {
            const { label, icon: Icon } = CONTENT[kind];
            return (
              <button key={kind} type="button" onClick={() => add(kind)} className="border-input hover:border-primary hover:text-primary flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-1 text-center text-[13px] leading-tight transition-colors">
                <Icon className="size-5" aria-hidden />
                {kind === 'document' && instagram ? 'PDF' : label}
              </button>
            );
          })}
        </div>
      )}
      <Problems list={general} />

      <div className="border-border mt-2 border-t pt-4">
        <h3 className="mb-2 text-sm font-medium">Próximo passo</h3>
        {waitsForChoice(config)
          ? <p className="text-muted-foreground text-[13px] leading-relaxed">O fluxo espera a pessoa tocar em uma opção. Cada opção leva ao passo escolhido nela.</p>
          : <StepTarget from={step} slot="next" value={config.next_node_key} />}
      </div>
    </div>
  );
}

const Problems = ({ list }: { list: { message: string }[] }) => list.length === 0 ? null : (
  <ul className="mt-2 flex flex-col gap-1 text-xs leading-relaxed text-[var(--flow-no)]">
    {[...new Set(list.map(({ message }) => message))].map((message) => <li key={message}>{message}</li>)}
  </ul>
);
