'use client';

/** "Quando alguém faz um comentário": which post, which words, what to answer in public. */

import { useId, useState } from 'react';
import { ImageIcon, Loader2, Plus, Trash2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { InstagramCommentTriggerConfig } from '@/lib/flows/types';
import { Switch } from '@/components/ui/switch';
import type { InstagramPost, InstagramPosts } from './instagram-posts';

export const FIELD =
  'border-input focus:border-primary placeholder:text-muted-foreground w-full rounded-md border bg-[var(--flow-card)] px-3 text-sm outline-none transition-colors';

export function SetupStep({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="mb-9">
      <h3 className="mb-3.5 text-[19px] leading-snug font-semibold text-balance">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

/** One grey block of the form. */
export const Block = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-[var(--flow-block)] rounded-md p-3">{children}</div>
);

export function Choice({ name, checked, onSelect, label, children }: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <Block>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
        <input type="radio" name={name} checked={checked} onChange={onSelect} className="peer sr-only" />
        <span className={cn(
          'peer-focus-visible:ring-primary/30 size-5 shrink-0 rounded-full bg-[var(--flow-card)] peer-focus-visible:ring-4',
          checked ? 'border-primary border-[6px]' : 'border-2 border-[var(--flow-line)]'
        )} />
        {label}
      </label>
      {checked && children && <div className="mt-3">{children}</div>}
    </Block>
  );
}

/** A grey block that opens with a switch. */
export function Toggle({ label, on, onChange, children }: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <Block>
      <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
        {label}
        <Switch checked={on} onCheckedChange={onChange} className="data-[unchecked]:bg-[var(--flow-line)]" />
      </label>
      {on && children && <div className="mt-3 flex flex-col gap-2">{children}</div>}
    </Block>
  );
}

const parse = (text: string) => [...new Set(text.split(',').map((word) => word.trim()).filter(Boolean))];

export function WordsField({ words, onChange, examples }: {
  words: string[];
  onChange: (words: string[]) => void;
  examples?: string[];
}) {
  // The draft keeps the comma being typed; undo and the examples change it from outside.
  const [draft, setDraft] = useState(words.join(', '));
  if (parse(draft).join() !== words.join()) setDraft(words.join(', '));
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="sr-only">Palavras</label>
      <input
        id={id} value={draft} placeholder="Digite uma ou mais palavras" className={cn(FIELD, 'h-10')}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(parse(e.target.value));
        }}
      />
      <p className="text-muted-foreground mt-1.5 text-xs">Use vírgulas para separar as palavras</p>
      {examples && (
        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-1.5 text-[13px]">
          Por exemplo:
          {examples.map((word) => (
            <button
              key={word} type="button" disabled={words.includes(word)} onClick={() => onChange([...words, word])}
              className="bg-primary-soft text-primary border-primary/25 hover:border-primary h-7 rounded-full border px-2.5 disabled:opacity-40"
            >
              {word}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const FIRST_POSTS = 4;
const EXAMPLES = ['Quero', 'Link', 'Preço'];

export function CommentSetup({ config, onChange, account }: {
  config: InstagramCommentTriggerConfig;
  onChange: (patch: Partial<InstagramCommentTriggerConfig>) => void;
  account: InstagramPosts;
}) {
  const { posts, after, loading, error, more } = account;
  const [all, setAll] = useState(false);
  const chosen = new Set(config.media.map(({ id }) => id));
  // A chosen post that is not among the first ones still shows.
  const shown = all ? posts : [
    ...posts.slice(0, FIRST_POSTS),
    ...posts.slice(FIRST_POSTS).filter(({ id }) => chosen.has(id)),
  ];
  const hidden = config.media.filter(({ id }) => !posts.some((post) => post.id === id)).length;
  const toggle = ({ id, caption, permalink }: InstagramPost) => onChange({
    media: chosen.has(id)
      ? config.media.filter((item) => item.id !== id)
      : [...config.media, { id, caption: caption?.slice(0, 120) ?? null, permalink }],
  });
  const replies = config.public_replies;
  return (
    <>
      <SetupStep title="Quando alguém faz um comentário">
        <Choice name="posts" checked={config.posts === 'chosen'} onSelect={() => onChange({ posts: 'chosen' })} label="em uma publicação ou Reel específico">
          {error && <p className="text-[13px]">{error}</p>}
          <div className="grid grid-cols-4 gap-1">
            {shown.map((post, i) => (
              <button
                key={post.id} type="button" onClick={() => toggle(post)} aria-pressed={chosen.has(post.id)}
                aria-label={post.caption?.slice(0, 80) || `Publicação ${i + 1}`} title={post.caption?.slice(0, 120)}
                className={cn('relative aspect-[3/4] overflow-hidden rounded-md bg-[var(--flow-card)] transition-opacity', chosen.has(post.id) ? 'outline-primary outline-[2.5px]' : 'hover:opacity-75')}
              >
                {post.thumbnail
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={post.thumbnail} alt="" className="size-full object-cover" />
                  : <ImageIcon className="text-muted-foreground m-auto size-5" />}
              </button>
            ))}
            {loading && posts.length === 0 && Array.from({ length: FIRST_POSTS }, (_, i) => <div key={i} className="crm-skeleton aspect-[3/4] !rounded-md" />)}
          </div>
          {!loading && !error && posts.length === 0 && <p className="text-muted-foreground text-[13px]">Este perfil ainda não tem publicações.</p>}
          {hidden > 0 && !loading && !error && (
            <p className="text-muted-foreground mt-2 text-xs">{hidden === 1 ? 'Mais 1 publicação antiga escolhida.' : `Mais ${hidden} publicações antigas escolhidas.`}</p>
          )}
          {(all ? after : posts.length > shown.length) && (
            <button type="button" onClick={() => (all ? void more() : setAll(true))} className="text-primary mt-2 flex min-h-9 items-center gap-2 px-1 text-sm hover:underline">
              {all ? 'Mostrar mais' : 'Mostrar todas'}
              {loading && <Loader2 className="size-3.5 animate-spin" />}
            </button>
          )}
        </Choice>
        <Choice name="posts" checked={config.posts === 'any'} onSelect={() => onChange({ posts: 'any' })} label="em qualquer publicação ou Reel" />
      </SetupStep>

      <SetupStep title="E esse comentário tem">
        <Choice name="words" checked={config.words === 'chosen'} onSelect={() => onChange({ words: 'chosen' })} label="uma palavra ou expressão específica">
          <WordsField words={config.keywords} onChange={(keywords) => onChange({ keywords })} examples={EXAMPLES} />
          <label className="mt-3.5 flex cursor-pointer items-center justify-between gap-4 text-[13px]">
            Aceitar com erro de digitação
            <Switch checked={config.typos !== false} onCheckedChange={(typos) => onChange({ typos })} className="data-[unchecked]:bg-[var(--flow-line)]" />
          </label>
        </Choice>
        <Choice name="words" checked={config.words === 'any'} onSelect={() => onChange({ words: 'any' })} label="qualquer palavra" />
        <Toggle label="responder ao comentário na publicação" on={replies.length > 0} onChange={(on) => onChange({ public_replies: on ? ['Já te mandei no direct'] : [] })}>
          {replies.map((reply, i) => (
            <div key={i} className="relative">
              <input
                value={reply} aria-label={`Resposta ${i + 1}`} maxLength={300} placeholder="Escreva a resposta" className={cn(FIELD, 'h-10 pr-10')}
                onChange={(e) => onChange({ public_replies: replies.map((item, j) => (j === i ? e.target.value : item)) })}
              />
              {replies.length > 1 && (
                <button
                  type="button" aria-label={`Remover resposta ${i + 1}`} onClick={() => onChange({ public_replies: replies.filter((_, j) => j !== i) })}
                  className="text-muted-foreground hover:text-foreground absolute top-1 right-1 flex size-8 items-center justify-center"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          ))}
          {replies.length < 10 && (
            <button type="button" onClick={() => onChange({ public_replies: [...replies, ''] })} className="text-primary flex min-h-9 items-center gap-1.5 self-start px-1 text-sm hover:underline">
              <Plus className="size-4" /> Outra resposta
            </button>
          )}
          {replies.length > 1 && <p className="text-muted-foreground px-1 text-xs">Cada comentário recebe uma delas, por sorteio.</p>}
        </Toggle>
        <Toggle label="começar também com a palavra enviada no Direct" on={Boolean(config.also_dm)} onChange={(also_dm) => onChange({ also_dm })} />
      </SetupStep>
    </>
  );
}
