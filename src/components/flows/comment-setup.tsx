'use client';

/** "Quando alguém faz um comentário": which post, which words, what to answer in public. */

import { useId, useState } from 'react';
import { ImageIcon, Loader2, Plus, Trash2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FIRST_REPLIES } from '@/lib/flows/triggers';
import type { InstagramCommentTriggerConfig } from '@/lib/flows/types';
import { Switch } from '@/components/ui/switch';
import type { InstagramPost, InstagramPosts } from './instagram-posts';

export const FIELD =
  'border-input focus:border-primary placeholder:text-muted-foreground w-full rounded-md border bg-[var(--flow-card)] px-3 text-sm outline-none transition-colors';

export function SetupStep({ title, children, onLook }: { title: string; children?: React.ReactNode; onLook?: () => void }) {
  return (
    <section className="flow-in mb-9 scroll-mt-6" onClickCapture={onLook} onFocusCapture={onLook}>
      <h3 className="mb-3.5 text-[19px] leading-snug font-semibold text-balance">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

/** One grey block of the form. */
export const Block = ({ children, onLook }: { children: React.ReactNode; onLook?: () => void }) => (
  // On the way in, so a more specific place inside has the last word.
  <div className="bg-[var(--flow-block)] rounded-md p-3" onClickCapture={onLook} onFocusCapture={onLook}>{children}</div>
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
      {checked && children && <div className="flow-in mt-3">{children}</div>}
    </Block>
  );
}

/** A grey block that opens with a switch. */
export function Toggle({ label, on, onChange, children, onLook }: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  children?: React.ReactNode;
  onLook?: () => void;
}) {
  return (
    <Block onLook={onLook}>
      <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
        {label}
        <Switch checked={on} onCheckedChange={onChange} className="data-[unchecked]:bg-[var(--flow-line)]" />
      </label>
      {on && children && <div className="flow-in mt-3 flex flex-col gap-2">{children}</div>}
    </Block>
  );
}

const parse = (text: string) => [...new Set(text.split(',').map((word) => word.trim()).filter(Boolean))];

export function WordsField({ words, onChange, examples, label = 'Palavras', placeholder = 'Digite uma ou mais palavras' }: {
  words: string[];
  onChange: (words: string[]) => void;
  examples?: string[];
  label?: string;
  placeholder?: string;
}) {
  // The draft keeps the comma being typed; undo and the examples change it from outside.
  const [draft, setDraft] = useState(words.join(', '));
  if (parse(draft).join() !== words.join()) setDraft(words.join(', '));
  const id = useId();
  return (
    <>
      <label htmlFor={id} className={label === 'Palavras' ? 'sr-only' : 'mb-1.5 block text-[13px]'}>{label}</label>
      <input
        id={id} value={draft} placeholder={placeholder} className={cn(FIELD, 'h-10')}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(parse(e.target.value));
        }}
      />
      <p className="text-muted-foreground mt-1.5 text-xs">Use vírgulas para separar</p>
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

interface PartProps {
  config: InstagramCommentTriggerConfig;
  onChange: (patch: Partial<InstagramCommentTriggerConfig>) => void;
}

export const postsReady = (config: InstagramCommentTriggerConfig) => config.posts !== 'chosen' || config.media.length > 0;
export const wordsReady = (config: InstagramCommentTriggerConfig) =>
  config.keywords.some((word) => word.trim()) || (config.words === 'any' && !config.also_dm);

export function CommentPosts({ config, onChange, account }: PartProps & { account: InstagramPosts }) {
  const { posts, after, loading, error, more } = account;
  const [all, setAll] = useState(false);
  // The post that turned out to be the next one is not a choice of this list.
  const next = config.posts === 'next' ? config.media[0] : undefined;
  const chosen = new Set(next ? [] : config.media.map(({ id }) => id));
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
  return (
    <>
      <Choice name="posts" checked={config.posts === 'chosen'} onSelect={() => onChange({ posts: 'chosen', ...(config.posts === 'next' ? { media: [], since: undefined } : {}) })} label="em uma publicação ou Reel específico">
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
      <Choice name="posts" checked={config.posts === 'next'} onSelect={() => onChange({ posts: 'next', media: [], since: undefined })} label="na próxima publicação ou Reel">
        {next ? (
          <div className="flex items-start justify-between gap-3 text-[13px]">
            <p className="min-w-0">Já está valendo para: <span className="font-medium break-words">{next.caption || 'publicação sem legenda'}</span></p>
            <button type="button" onClick={() => onChange({ media: [], since: undefined })} className="text-primary shrink-0 hover:underline">Esperar outra</button>
          </div>
        ) : <p className="text-muted-foreground text-[13px] leading-relaxed">Vale para a primeira publicação feita depois que você ativar o fluxo.</p>}
      </Choice>
    </>
  );
}

export function CommentWords({ config, onChange }: PartProps) {
  // Kept open while its field is empty, until it is turned off.
  const [avoiding, setAvoiding] = useState(Boolean(config.exclude?.length));
  return (
    <>
      <Choice name="words" checked={config.words === 'chosen'} onSelect={() => onChange({ words: 'chosen' })} label="uma palavra ou expressão específica">
        <WordsField words={config.keywords} onChange={(keywords) => onChange({ keywords })} examples={EXAMPLES} />
        <label className="mt-3.5 flex cursor-pointer items-center justify-between gap-4 text-[13px]">
          Aceitar com erro de digitação
          <Switch checked={config.typos !== false} onCheckedChange={(typos) => onChange({ typos })} className="data-[unchecked]:bg-[var(--flow-line)]" />
        </label>
        <label className="mt-3.5 flex cursor-pointer items-center justify-between gap-4 text-[13px]">
          Ignorar se tiver outra palavra
          <Switch
            checked={avoiding} className="data-[unchecked]:bg-[var(--flow-line)]"
            onCheckedChange={(on) => {
              setAvoiding(on);
              if (!on) onChange({ exclude: [] });
            }}
          />
        </label>
        {avoiding && (
          <div className="flow-in mt-2.5">
            <WordsField label="Palavras que o comentário não pode ter" words={config.exclude ?? []} onChange={(exclude) => onChange({ exclude })} />
          </div>
        )}
      </Choice>
      <Choice name="words" checked={config.words === 'any'} onSelect={() => onChange({ words: 'any' })} label="qualquer palavra" />
    </>
  );
}

export const CommentAlsoDm = ({ config, onChange }: PartProps) => (
  <Toggle label="começar também com a palavra enviada no Direct" on={Boolean(config.also_dm)} onChange={(also_dm) => onChange({ also_dm })}>
    {config.words === 'any' && <WordsField label="Palavra enviada no Direct" words={config.keywords} onChange={(keywords) => onChange({ keywords })} />}
  </Toggle>
);

export function CommentReplies({ config, onChange }: PartProps) {
  const replies = config.public_replies;
  return (
    <div className="flex flex-col gap-2">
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
    </div>
  );
}

/** The replies as a question of their own. */
export function CommentRepliesChoice({ config, onChange }: PartProps) {
  const [kept, setKept] = useState(config.public_replies.length > 0 ? config.public_replies : FIRST_REPLIES);
  const on = config.public_replies.length > 0;
  return (
    <>
      <Choice name="replies" checked={on} onSelect={() => onChange({ public_replies: kept })} label="sim, responder em público">
        <CommentReplies config={config} onChange={onChange} />
      </Choice>
      <Choice
        name="replies" checked={!on} label="não, só enviar no Direct"
        onSelect={() => {
          setKept(config.public_replies);
          onChange({ public_replies: [] });
        }}
      />
    </>
  );
}

/** The same questions one under the other. `look` tells which part is being used. */
export function CommentSetup({ config, onChange, account, look, sections }: PartProps & {
  account: InstagramPosts;
  look: (place: 'post' | 'comments' | 'dm') => void;
  /** How many of the two are open. */
  sections: number;
}) {
  return (
    <>
      <SetupStep title="Quando alguém faz um comentário" onLook={() => look('post')}>
        <CommentPosts config={config} onChange={onChange} account={account} />
      </SetupStep>
      {sections > 1 && (
        <SetupStep title="E esse comentário tem">
          <div className="flex flex-col gap-2" onClickCapture={() => look('comments')} onFocusCapture={() => look('comments')}>
            <CommentWords config={config} onChange={onChange} />
            <Toggle label="responder ao comentário na publicação" on={config.public_replies.length > 0} onChange={(on) => onChange({ public_replies: on ? FIRST_REPLIES : [] })}>
              <CommentReplies config={config} onChange={onChange} />
            </Toggle>
          </div>
          <div onClickCapture={() => look('dm')} onFocusCapture={() => look('dm')}>
            <CommentAlsoDm config={config} onChange={onChange} />
          </div>
        </SetupStep>
      )}
    </>
  );
}
