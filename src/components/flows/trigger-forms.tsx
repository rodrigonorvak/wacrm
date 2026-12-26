'use client';

/** What each trigger asks, apart from the comments on a post (comment-setup). */

import { useState } from 'react';
import { Check, Copy, ExternalLink, ImageIcon, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import type {
  AdTriggerConfig, InstagramCommentTriggerConfig, KeywordMatch, KeywordRule, KeywordTriggerConfig, RefLinkTriggerConfig, StoryReplyTriggerConfig,
} from '@/lib/flows/types';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Block, Choice, FIELD, Toggle, WordsField } from './comment-setup';
import type { InstagramPosts } from './instagram-posts';

type Change<T> = (patch: Partial<T>) => void;
const EXAMPLES = ['Quero', 'Link', 'Preço'];

export const MATCHES: Record<KeywordMatch, string> = {
  contains: 'contém',
  exact: 'é igual a',
  word: 'contém a palavra inteira',
  starts: 'começa com',
  excludes: 'não contém',
};
const INTENTS = ['Quer saber o preço', 'Quer agendar uma visita', 'Quer falar com uma pessoa'];

function Rule({ rule, onChange, onRemove, examples }: {
  rule: KeywordRule;
  onChange: (rule: KeywordRule) => void;
  onRemove?: () => void;
  examples?: string[];
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-sm">A mensagem</span>
        <Select value={rule.match_type} onValueChange={(value) => onChange({ ...rule, match_type: value as KeywordMatch })}>
          <SelectTrigger size="sm" aria-label="Como comparar" className="border-input min-w-0 flex-1 bg-[var(--flow-card)] data-[size=sm]:rounded-md">
            <SelectValue>{(value: KeywordMatch) => MATCHES[value]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(MATCHES) as KeywordMatch[]).map((id) => <SelectItem key={id} value={id}>{MATCHES[id]}</SelectItem>)}
          </SelectContent>
        </Select>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label="Remover condição" className="text-muted-foreground hover:text-foreground -mr-1 flex size-9 items-center justify-center">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      <WordsField words={rule.keywords} onChange={(keywords) => onChange({ ...rule, keywords })} examples={examples} />
    </div>
  );
}

const MAX_RULES = 5;

export function MessageForm({ config, onChange, ai }: {
  config: KeywordTriggerConfig;
  onChange: Change<KeywordTriggerConfig>;
  /** Understanding the message with the company's AI. */
  ai: boolean;
}) {
  const rules = config.rules ?? [];
  const setRule = (at: number, rule: KeywordRule | null) =>
    onChange({ rules: rules.flatMap((item, i) => (i === at ? (rule ? [rule] : []) : [item])) });
  const words = (
    <div className="flex flex-col gap-4">
      <Rule
        rule={{ match_type: config.match_type ?? 'contains', keywords: config.keywords ?? [] }}
        onChange={(rule) => onChange(rule)} examples={EXAMPLES}
      />
      {rules.map((rule, i) => (
        <div key={i} className="flow-in border-border border-t pt-4">
          <p className="text-muted-foreground mb-2 text-xs">e também</p>
          <Rule rule={rule} onChange={(next) => setRule(i, next)} onRemove={() => setRule(i, null)} />
        </div>
      ))}
      {rules.length < MAX_RULES && (
        <button
          type="button" onClick={() => onChange({ rules: [...rules, { match_type: 'excludes', keywords: [] }] })}
          className="text-primary flex min-h-9 items-center gap-1.5 self-start text-sm hover:underline"
        >
          <Plus className="size-4" /> Condição da mensagem
        </button>
      )}
    </div>
  );
  if (!ai) return <Block>{words}</Block>;
  return (
    <>
      <Choice name="message" checked={config.mode !== 'intent'} onSelect={() => onChange({ mode: 'words' })} label="palavras ou expressões">
        {words}
      </Choice>
      <Choice name="message" checked={config.mode === 'intent'} onSelect={() => onChange({ mode: 'intent' })} label="uma intenção, com as palavras que a pessoa usar">
        <textarea
          value={config.intent ?? ''} rows={3} maxLength={300} aria-label="O que a pessoa quer" placeholder="Ex.: a pessoa quer saber quanto custa o curso"
          onChange={(e) => onChange({ intent: e.target.value })} className={cn(FIELD, 'resize-none py-2.5')}
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {INTENTS.map((text) => (
            <button
              key={text} type="button" onClick={() => onChange({ intent: text })}
              className="bg-primary-soft text-primary border-primary/25 hover:border-primary h-7 rounded-full border px-2.5 text-[13px]"
            >
              {text}
            </button>
          ))}
        </div>
        <p className="text-muted-foreground mt-3 text-xs leading-relaxed">
          Usa a IA ligada em Agentes de IA e consome o saldo dela. Só é consultada quando nenhum gatilho por palavra serviu.
        </p>
      </Choice>
    </>
  );
}

export const storyReady = (config: StoryReplyTriggerConfig) => config.stories !== 'chosen' || Boolean(config.media?.length);

export function StoryPick({ config, onChange, stories }: {
  config: StoryReplyTriggerConfig;
  onChange: Change<StoryReplyTriggerConfig>;
  stories: InstagramPosts['stories'];
}) {
  const chosen = new Set(config.media?.map(({ id }) => id));
  const gone = stories.loading || stories.error ? 0 : (config.media ?? []).filter(({ id }) => !stories.items.some((story) => story.id === id)).length;
  return (
    <>
      <Choice name="stories" checked={config.stories !== 'chosen'} onSelect={() => onChange({ stories: 'any' })} label="qualquer story" />
      <Choice name="stories" checked={config.stories === 'chosen'} onSelect={() => onChange({ stories: 'chosen' })} label="um story específico">
        {stories.error && <p className="text-[13px]">{stories.error}</p>}
        <div className="grid grid-cols-4 gap-1">
          {stories.items.map((story, i) => (
            <button
              key={story.id} type="button" aria-pressed={chosen.has(story.id)} aria-label={`Story ${i + 1}`}
              onClick={() => onChange({
                media: chosen.has(story.id)
                  ? config.media!.filter(({ id }) => id !== story.id)
                  : [...(config.media ?? []), { id: story.id, permalink: story.permalink }],
              })}
              className={cn('aspect-[9/16] overflow-hidden rounded-md bg-[var(--flow-card)] transition-opacity', chosen.has(story.id) ? 'outline-primary outline-[2.5px]' : 'hover:opacity-75')}
            >
              {story.thumbnail
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={story.thumbnail} alt="" className="size-full object-cover" />
                : <ImageIcon className="text-muted-foreground m-auto size-5" />}
            </button>
          ))}
          {stories.loading && Array.from({ length: 4 }, (_, i) => <div key={i} className="crm-skeleton aspect-[9/16] !rounded-md" />)}
        </div>
        {!stories.loading && !stories.error && stories.items.length === 0 && (
          <p className="text-muted-foreground text-[13px]">Não há nenhum story no ar agora. Publique o story e volte aqui.</p>
        )}
        {gone > 0 && (
          <div className="mt-2 flex items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">{gone === 1 ? '1 story escolhido já saiu do ar.' : `${gone} stories escolhidos já saíram do ar.`}</span>
            <button type="button" className="text-primary min-h-9 hover:underline" onClick={() => onChange({ media: config.media!.filter(({ id }) => stories.items.some((story) => story.id === id)) })}>
              Retirar
            </button>
          </div>
        )}
        <p className="text-muted-foreground mt-2 text-xs">O story fica 24 horas no ar.</p>
      </Choice>
    </>
  );
}

export function StoryWords({ words, onChange }: { words: string[]; onChange: (words: string[]) => void }) {
  const [chosen, setChosen] = useState(words.length > 0);
  return (
    <>
      <Choice
        name="story" checked={!chosen} label="qualquer mensagem"
        onSelect={() => {
          setChosen(false);
          onChange([]);
        }}
      />
      <Choice name="story" checked={chosen} onSelect={() => setChosen(true)} label="uma palavra ou expressão específica">
        <WordsField words={words} onChange={onChange} examples={EXAMPLES} />
      </Choice>
    </>
  );
}

export const StoryLike = ({ config, onChange }: { config: StoryReplyTriggerConfig; onChange: Change<StoryReplyTriggerConfig> }) => (
  <Toggle label="curtir a resposta da pessoa" on={Boolean(config.like)} onChange={(like) => onChange({ like })} />
);

export function LiveWords({ config, onChange }: { config: InstagramCommentTriggerConfig; onChange: Change<InstagramCommentTriggerConfig> }) {
  return (
    <>
      <Choice name="live" checked={config.words !== 'any'} onSelect={() => onChange({ words: 'chosen' })} label="uma palavra ou expressão específica">
        <WordsField words={config.keywords} onChange={(keywords) => onChange({ keywords })} examples={EXAMPLES} />
      </Choice>
      <Choice name="live" checked={config.words === 'any'} onSelect={() => onChange({ words: 'any' })} label="qualquer palavra" />
      <p className="text-muted-foreground mt-1 px-1 text-xs leading-relaxed">Vale para os comentários feitos durante a transmissão. Cada comentário recebe uma mensagem no Direct.</p>
    </>
  );
}

/** Only what Instagram delivers back. */
const cleanRef = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, '-').replace(/[^A-Za-z0-9_=-]/g, '').slice(0, 100);

export function RefLinkForm({ config, onChange, username }: {
  config: Partial<RefLinkTriggerConfig>;
  onChange: Change<RefLinkTriggerConfig>;
  username: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const link = `https://ig.me/m/${username ?? 'seu_perfil'}?ref=${config.ref ?? ''}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie.');
    }
  };
  return (
    <>
      <Block>
        <p className="mb-2 text-sm">Compartilhe este link</p>
        <p className="border-input rounded-md border bg-[var(--flow-card)] px-3 py-2.5 text-sm break-all select-all">{link}</p>
        <Button size="sm" className="mt-3 w-full" disabled={!username || !config.ref} onClick={() => void copy()}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copiado' : 'Copiar link'}
        </Button>
        {!username && <p className="text-muted-foreground mt-2 text-xs">Conecte o Instagram em Configurações → Plugins para ter o link do seu perfil.</p>}
      </Block>
      <Block>
        <label className="block text-sm">
          Código do link
          <input value={config.ref ?? ''} onChange={(e) => onChange({ ref: cleanRef(e.target.value) })} className={cn(FIELD, 'mt-2 h-10')} />
        </label>
        <p className="text-muted-foreground mt-1.5 text-xs">Ajuda a saber de onde a pessoa veio. Se mudar o código, o link antigo para de funcionar.</p>
      </Block>
      <p className="text-muted-foreground px-1 text-xs leading-relaxed">
        Funciona no aplicativo do Instagram. Quem nunca conversou com você começa o fluxo depois de enviar a primeira mensagem.
      </p>
    </>
  );
}

const AD_STEPS = [
  'No Gerenciador de Anúncios, crie uma campanha de engajamento ou de vendas.',
  'Em local da conversão, escolha os apps de mensagem e marque o Instagram.',
  'Monte o anúncio com o perfil que está conectado aqui e publique.',
  'Ative este fluxo. Quem tocar no anúncio e enviar mensagem entra nele.',
];

export function AdForm({ config, onChange }: { config: Partial<AdTriggerConfig>; onChange: Change<AdTriggerConfig> }) {
  return (
    <>
      <Block>
        <ol className="flex flex-col gap-3 text-sm leading-snug">
          {AD_STEPS.map((step, i) => (
            <li key={step} className="flex gap-3">
              <span className="text-primary font-semibold tabular-nums">{i + 1}</span>{step}
            </li>
          ))}
        </ol>
        <a
          href="https://adsmanager.facebook.com/" target="_blank" rel="noreferrer"
          className="text-primary mt-3 inline-flex min-h-9 items-center gap-1.5 text-sm hover:underline"
        >
          Abrir o Gerenciador de Anúncios <ExternalLink className="size-3.5" />
        </a>
      </Block>
      <Choice name="ads" checked={config.ads !== 'chosen'} onSelect={() => onChange({ ads: 'any' })} label="qualquer anúncio" />
      <Choice name="ads" checked={config.ads === 'chosen'} onSelect={() => onChange({ ads: 'chosen' })} label="anúncios específicos">
        <WordsField label="Número de cada anúncio" placeholder="Ex.: 120210000000000000" words={config.ad_ids ?? []} onChange={(ids) => onChange({ ad_ids: ids })} />
        <p className="text-muted-foreground mt-1.5 text-xs">É a “Identificação do anúncio”, no Gerenciador.</p>
      </Choice>
    </>
  );
}
