'use client';

/** The "Quando…" side of a flow: its triggers, how each one is set up, and what comes next. */

import { useState } from 'react';
import { ChevronLeft, Copy, EllipsisVertical, Pencil, Trash2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  CHANNEL_TRIGGERS, MAX_TRIGGERS, commentConfig, copyTrigger, newFlowTrigger, triggerWords, type FlowTrigger, type TriggerId, type TriggerState,
} from '@/lib/flows/triggers';
import type { AdTriggerConfig, ContactTriggerId, KeywordTriggerConfig, RefLinkTriggerConfig, StoryReplyTriggerConfig } from '@/lib/flows/types';
import { validateFlowForActivation, type ValidationIssue } from '@/lib/flows/validate';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { isContactTrigger } from '@/lib/flows/contact-trigger';
import { ChannelMark, type FlowChannel } from './channel-icons';
import { Block, CommentAlsoDm, CommentPosts, CommentRepliesChoice, CommentSetup, CommentWords, SetupStep, WordsField, postsReady, wordsReady } from './comment-setup';
import { CONTACT_ICON, ContactTriggerForm, contactTriggerDetail } from './contact-forms';
import type { ContactOptions } from './contact-options';
import { useInstagramPosts, type InstagramPosts } from './instagram-posts';
import { useFlowEditor, type TriggerView } from './flow-editor-state';
import type { PhoneTab } from './phone-preview';
import { SetupWizard, type WizardStep } from './setup-wizard';
import { AdForm, LiveWords, MATCHES, MessageForm, RefLinkForm, StoryLike, StoryPick, StoryWords, storyReady } from './trigger-forms';
import { TriggerPicker } from './trigger-picker';
import { IssueLine } from './validation-panel';

export const TRIGGERS: Record<TriggerId, { name: string; when: string }> = {
  instagram_comment: { name: 'Comentários na publicação ou Reel', when: 'A pessoa deixa um comentário em sua publicação ou Reel' },
  instagram_story_reply: { name: 'Resposta ao story', when: 'A pessoa responde ao seu story' },
  keyword: { name: 'Mensagem', when: 'A pessoa envia uma mensagem' },
  instagram_ad: { name: 'Anúncios no Instagram', when: 'A pessoa chega ao Direct por um anúncio seu' },
  instagram_live_comment: { name: 'Comentários ao vivo', when: 'A pessoa comenta na sua transmissão ao vivo' },
  instagram_ref_link: { name: 'Link de referência', when: 'A pessoa abre o Direct por um link seu' },
  first_inbound_message: { name: 'Primeira mensagem', when: 'A pessoa escreve pela primeira vez' },
  contact_created: { name: 'Novo contato criado', when: 'Um contato novo entra no CRM' },
  custom_field_changed: { name: 'Campo do usuário alterado', when: 'Um campo criado por você muda no contato' },
  system_field_changed: { name: 'Campo do sistema alterado', when: 'O nome, telefone, e-mail ou empresa do contato muda' },
  tag_added: { name: 'Etiqueta atribuída', when: 'O contato recebe uma etiqueta' },
  tag_removed: { name: 'Etiqueta removida', when: 'Uma etiqueta é tirada do contato' },
  contact_date: { name: 'Data e hora', when: 'Chega o dia de uma data do contato' },
};

/** The channel, or the drawing of the event when it does not come from a channel. */
export function TriggerMark({ type, channel, className }: { type: TriggerId; channel?: FlowChannel; className?: string }) {
  if (!isContactTrigger(type)) return <ChannelMark channel={channel} className={className} />;
  const Icon = CONTACT_ICON[type];
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-[var(--flow-tabs)]', className)}>
      <Icon className="size-[58%]" strokeWidth={1.9} aria-hidden />
    </span>
  );
}

export const triggersOf = (channel?: string) =>
  CHANNEL_TRIGGERS[channel === 'instagram' ? 'instagram' : 'whatsapp'];

/** One line under the trigger: what is set, or what is missing. */
export function triggerDetail(id: TriggerId, config: Record<string, unknown>, nameOf?: ContactOptions['nameOf']): string {
  if (isContactTrigger(id)) return contactTriggerDetail(id, config, nameOf);
  const words = triggerWords(config).join(', ');
  switch (id) {
    case 'first_inbound_message':
      return 'Uma vez por pessoa';
    case 'instagram_story_reply': {
      const { stories, media = [] } = config as StoryReplyTriggerConfig;
      const which = stories !== 'chosen' ? '' : media.length > 1 ? `${media.length} stories · ` : media.length ? '1 story · ' : 'Escolha o story · ';
      return which + (words || (which ? 'qualquer resposta' : 'Qualquer resposta'));
    }
    case 'keyword': {
      const { mode, intent, match_type, rules } = config as unknown as KeywordTriggerConfig;
      if (mode === 'intent') return intent?.trim() ? `Intenção: ${intent}` : 'Descreva a intenção';
      const more = rules?.filter((rule) => rule.keywords.length > 0).length ?? 0;
      if (!words) return 'Escolha a palavra';
      return `${match_type && match_type !== 'contains' ? `${MATCHES[match_type]}: ` : ''}${words}${more ? ` · mais ${more} ${more === 1 ? 'condição' : 'condições'}` : ''}`;
    }
    case 'instagram_live_comment':
      return config.words === 'any' ? 'Qualquer comentário' : words || 'Escolha a palavra';
    case 'instagram_ref_link':
      return typeof config.ref === 'string' && config.ref ? config.ref : 'Escreva o código do link';
    case 'instagram_ad': {
      const { ads, ad_ids = [] } = config as Partial<AdTriggerConfig>;
      if (ads !== 'chosen') return 'Qualquer anúncio';
      return ad_ids.length > 1 ? `${ad_ids.length} anúncios` : ad_ids.length ? '1 anúncio' : 'Informe o anúncio';
    }
  }
  const comment = commentConfig(config);
  return `${postsValue(comment)} · ${comment.words === 'any' ? 'qualquer comentário' : words || 'escolha a palavra'}`;
}

function postsValue(config: ReturnType<typeof commentConfig>) {
  if (config.posts === 'any') return 'Qualquer publicação';
  if (config.posts === 'next') return 'Próxima publicação';
  return config.media.length > 1 ? `${config.media.length} publicações` : config.media.length ? '1 publicação' : 'Escolha a publicação';
}

/** The given name, or the kind of trigger with a number when there are others alike. */
export function triggerName(trigger: FlowTrigger, list: FlowTrigger[]): string {
  if (trigger.name) return trigger.name;
  const alike = list.filter(({ type }) => type === trigger.type);
  return TRIGGERS[trigger.type].name + (alike.length > 1 ? ` #${alike.indexOf(trigger) + 1}` : '');
}

/**
 * Adding, removing and opening triggers, shared by the board and the list.
 * `shown`: the board keeps a trigger on screen while its panel slides away.
 */
export function useTriggers(shown?: TriggerView) {
  const { state, setState, triggerView, openTriggers } = useFlowEditor();
  const view = shown ?? triggerView;
  const list = state.triggers;
  const setList = (change: (list: FlowTrigger[]) => FlowTrigger[]) => setState((s) => ({ ...s, triggers: change(s.triggers) }));
  const patch = (id: string, change: Partial<FlowTrigger>) =>
    setList((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));
  return {
    list,
    // A trigger taken away (undo included) closes its form.
    setup: list.find(({ id }) => id === view) ?? null,
    open: (id: string | null) => openTriggers(id ?? 'list'),
    picking: triggerView === 'pick',
    setPicking: (open: boolean) => openTriggers(open ? 'pick' : 'list'),
    add: (type: TriggerId) => {
      const trigger = newFlowTrigger(type);
      setList((all) => [...all, trigger]);
      openTriggers(trigger.id);
    },
    copy: (trigger: FlowTrigger) => {
      const copy = copyTrigger(trigger);
      setList((all) => all.flatMap((item) => (item.id === trigger.id ? [item, copy] : [item])));
    },
    remove: (id: string) => setList((all) => all.filter((item) => item.id !== id)),
    rename: (id: string, name: string) => patch(id, { name: name.trim() || undefined }),
  };
}
export type Triggers = ReturnType<typeof useTriggers>;

export function NewTriggerButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        'border-primary/45 text-primary hover:border-primary nodrag w-full rounded-lg border-[1.5px] border-dashed px-3 py-3.5 text-sm transition-colors',
        className
      )}
    >
      + Novo gatilho
    </button>
  );
}

export function TriggerCards({ triggers, issues }: { triggers: Triggers; issues: ValidationIssue[] }) {
  const { flow, contactOptions } = useFlowEditor();
  const { list } = triggers;
  return (
    <div className="flex flex-col gap-3">
      {list.map((trigger) => {
        const name = triggerName(trigger, list);
        const missing = issues.some((issue) => issue.trigger_id === trigger.id && issue.severity === 'error');
        return (
          <div key={trigger.id} className="border-input hover:border-primary/60 relative rounded-lg border transition-colors">
            <button type="button" onClick={() => triggers.open(trigger.id)} className="flex w-full gap-3 rounded-lg py-3 pr-11 pl-3.5 text-left">
              <TriggerMark type={trigger.type} channel={flow.channel} className="mt-0.5 size-[18px]" />
              <span className="min-w-0">
                <span className="text-muted-foreground block truncate text-xs">{name}</span>
                <span className="mt-0.5 block text-sm leading-snug">{TRIGGERS[trigger.type].when}</span>
                <span className={cn('mt-1.5 line-clamp-2 block text-xs break-words', missing ? 'text-[var(--flow-no)]' : 'text-muted-foreground')}>{triggerDetail(trigger.type, trigger.config, contactOptions.nameOf)}</span>
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`Opções: ${name}`} className="text-muted-foreground hover:bg-muted hover:text-foreground absolute top-2 right-2 flex size-8 items-center justify-center rounded-md">
                <EllipsisVertical className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => triggers.open(trigger.id)} className="gap-2.5 py-2"><Pencil className="size-4" /> Editar</DropdownMenuItem>
                <DropdownMenuItem disabled={list.length >= MAX_TRIGGERS} onClick={() => triggers.copy(trigger)} className="gap-2.5 py-2"><Copy className="size-4" /> Duplicar</DropdownMenuItem>
                <DropdownMenuItem onClick={() => triggers.remove(trigger.id)} className="gap-2.5 py-2 text-[var(--flow-no)] focus:text-[var(--flow-no)]"><Trash2 className="size-4" /> Apagar</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
      <NewTriggerButton onClick={() => triggers.setPicking(true)} />
    </div>
  );
}

/** All the questions of a trigger on one page, for the quick automation. */
export function TriggerSetup({ id, value, onChange, account, look, sections }: {
  id: TriggerId;
  value: TriggerState;
  onChange: (config: Record<string, unknown>) => void;
  account: InstagramPosts;
  look: (tab: PhoneTab) => void;
  /** Open parts of a trigger that has more than one. */
  sections: number;
}) {
  const words = triggerWords(value.trigger_config);
  if (id === 'instagram_comment') return <CommentSetup config={commentConfig(value.trigger_config)} onChange={onChange} account={account} look={look} sections={sections} />;
  if (id === 'instagram_story_reply') {
    return (
      <SetupStep title="Quando alguém responder a um story com" onLook={() => look('story')}>
        <StoryWords words={words} onChange={(keywords) => onChange({ keywords })} />
      </SetupStep>
    );
  }
  return (
    <SetupStep title="Quando alguém enviar uma mensagem com" onLook={() => look('dm')}>
      <Block>
        <p className="mb-2.5 text-sm">uma palavra ou expressão específica</p>
        <WordsField words={words} onChange={(keywords) => onChange({ keywords })} examples={['Quero', 'Link', 'Preço']} />
      </Block>
    </SetupStep>
  );
}

/** Whether nothing is missing in one trigger, by the same rules that allow activating. */
const isReady = ({ type, config }: FlowTrigger) =>
  !validateFlowForActivation({ name: '-', trigger_type: type, trigger_config: config, entry_node_id: null }, [])
    .some(({ scope, severity }) => scope === 'trigger' && severity === 'error');

const CONTACT_TITLE: Record<ContactTriggerId, string> = {
  contact_created: 'Quando um contato novo for criado',
  custom_field_changed: 'Quando este campo do contato mudar',
  system_field_changed: 'Quando este dado do contato mudar',
  tag_added: 'Quando o contato receber',
  tag_removed: 'Quando for tirada do contato',
  contact_date: 'Quando chegar a data',
};

/** One trigger of the flow being edited, one question at a time. */
export function EditorTriggerSetup({ trigger, account, look, issues, bodyClassName, footerClassName }: {
  trigger: FlowTrigger;
  account: InstagramPosts;
  look: (tab: PhoneTab) => void;
  issues: ValidationIssue[];
  bodyClassName?: string;
  footerClassName?: string;
}) {
  const { flow, setState, openTriggers, contactOptions } = useFlowEditor();
  const onChange = (patch: Record<string, unknown>) =>
    setState((s) => ({
      ...s,
      triggers: s.triggers.map((item) => (item.id === trigger.id ? { ...item, config: { ...item.config, ...patch } } : item)),
    }));
  const { type } = trigger;
  const words = triggerWords(trigger.config);
  const one = (title: string, tab: PhoneTab, body: React.ReactNode): WizardStep[] =>
    [{ title, value: '', ready: isReady(trigger), look: () => look(tab), body }];
  let steps: WizardStep[];
  switch (type) {
    case 'instagram_comment': {
      const config = commentConfig(trigger.config);
      const replies = config.public_replies.filter((reply) => reply.trim()).length;
      const refused = config.exclude?.length ? ` · ignora: ${config.exclude.join(', ')}` : '';
      steps = [
        {
          title: 'Qual publicação ou Reel?', ready: postsReady(config), look: () => look('post'),
          value: config.posts !== 'any' && config.media.length === 1 ? config.media[0].caption || '1 publicação' : postsValue(config),
          body: <CommentPosts config={config} onChange={onChange} account={account} />,
        },
        {
          title: 'O que a pessoa precisa comentar?', ready: wordsReady(config), look: () => look('comments'),
          value: (config.words === 'any' ? 'Qualquer comentário' : words.length ? words.join(', ') + refused : 'Escolha a palavra')
            + (config.also_dm ? ' · vale também no Direct' : ''),
          body: <><CommentWords config={config} onChange={onChange} /><CommentAlsoDm config={config} onChange={onChange} /></>,
        },
        {
          title: 'Responder também na publicação?', look: () => look('comments'),
          ready: config.public_replies.length === 0 || replies > 0,
          value: replies === 0 ? 'Não, só no Direct' : replies === 1 ? 'Sim, com 1 resposta' : `Sim, com ${replies} respostas sorteadas`,
          body: <CommentRepliesChoice config={config} onChange={onChange} />,
        },
      ];
      break;
    }
    case 'instagram_story_reply': {
      const config = trigger.config as StoryReplyTriggerConfig;
      const count = config.media?.length ?? 0;
      steps = [
        {
          title: 'Qual story?', leave: () => config.stories ?? onChange({ stories: 'any' }), ready: storyReady(config), look: () => look('story'),
          value: config.stories !== 'chosen' ? 'Qualquer story' : count > 1 ? `${count} stories` : count ? '1 story' : 'Escolha o story',
          body: <StoryPick config={config} onChange={onChange} stories={account.stories} />,
        },
        {
          title: 'O que a pessoa precisa responder?', ready: true, look: () => look('story'),
          value: (words.join(', ') || 'Qualquer resposta') + (config.like ? ' · curtir a resposta' : ''),
          body: <><StoryWords words={words} onChange={(keywords) => onChange({ keywords })} /><StoryLike config={config} onChange={onChange} /></>,
        },
      ];
      break;
    }
    case 'instagram_live_comment':
      steps = one('Quando alguém comentar no ao vivo', 'live', <LiveWords config={commentConfig(trigger.config)} onChange={onChange} />);
      break;
    case 'instagram_ref_link':
      steps = one('Quando alguém abrir o Direct pelo link', 'dm', <RefLinkForm config={trigger.config as Partial<RefLinkTriggerConfig>} onChange={onChange} username={account.profile.username} />);
      break;
    case 'instagram_ad':
      steps = one('Quando alguém chegar por um anúncio', 'dm', <AdForm config={trigger.config as Partial<AdTriggerConfig>} onChange={onChange} />);
      break;
    case 'first_inbound_message':
      steps = one('Quando alguém escrever pela primeira vez', 'dm', (
        <Block><p className="text-sm leading-relaxed">O fluxo começa na primeira mensagem de cada pessoa, seja qual for o texto. Não há nada para configurar.</p></Block>
      ));
      break;
    case 'contact_created':
    case 'custom_field_changed':
    case 'system_field_changed':
    case 'tag_added':
    case 'tag_removed':
    case 'contact_date':
      steps = one(CONTACT_TITLE[type], 'dm', (
        <ContactTriggerForm type={type} config={trigger.config} onChange={onChange} options={contactOptions} instagram={flow.channel === 'instagram'} />
      ));
      break;
    default:
      steps = one('Quando alguém enviar uma mensagem com', 'dm', (
        <MessageForm config={trigger.config as unknown as KeywordTriggerConfig} onChange={onChange} ai={flow.channel === 'instagram'} />
      ));
  }
  return (
    <SetupWizard
      key={trigger.id} steps={steps} fresh={type === 'instagram_story_reply' && !('stories' in trigger.config)} onSaved={() => openTriggers('list')}
      issues={<TriggerIssues issues={issues.filter((issue) => issue.trigger_id === trigger.id)} />}
      bodyClassName={bodyClassName} footerClassName={footerClassName}
    />
  );
}

/** The same settings in the list view, without the board around. */
export function TriggerSection({ issues }: { issues: ValidationIssue[] }) {
  const { flow } = useFlowEditor();
  const triggers = useTriggers();
  const { setup, list } = triggers;
  const account = useInstagramPosts(flow.channel === 'instagram' && setup !== null, setup?.type === 'instagram_story_reply');
  return (
    <section className="bg-card rounded-2xl p-5">
      <div className="mb-4 flex min-h-8 items-center gap-2">
        {setup && (
          <button type="button" onClick={() => triggers.open(null)} aria-label="Voltar" className="hover:bg-muted -ml-2 flex size-9 shrink-0 items-center justify-center rounded-md">
            <ChevronLeft className="size-5" />
          </button>
        )}
        {setup
          ? <TriggerTitle key={setup.id} trigger={setup} triggers={triggers} />
          : <h2 className="text-base font-semibold">Quando…</h2>}
      </div>
      {setup
        ? <EditorTriggerSetup trigger={setup} account={account} look={() => {}} issues={issues} footerClassName="mt-5" />
        : <><TriggerCards triggers={triggers} issues={issues} /><TriggerIssues issues={list.length > 1 ? [] : issues} /></>}
      <TriggerPicker triggers={triggers} />
    </section>
  );
}

/** The name of the trigger, with the pencil that lets it be changed. */
export function TriggerTitle({ trigger, triggers }: { trigger: FlowTrigger; triggers: Triggers }) {
  const [editing, setEditing] = useState(false);
  const name = triggerName(trigger, triggers.list);
  if (!editing) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <h2 className="truncate text-base font-semibold">{name}</h2>
        <button type="button" onClick={() => setEditing(true)} aria-label="Renomear gatilho" title="Renomear" className="text-muted-foreground hover:text-foreground flex size-8 shrink-0 items-center justify-center rounded-md">
          <Pencil className="size-3.5" />
        </button>
      </span>
    );
  }
  const save = (value: string) => {
    if (value.trim() !== name) triggers.rename(trigger.id, value);
    setEditing(false);
  };
  return (
    <input
      autoFocus defaultValue={name} maxLength={60} aria-label="Nome do gatilho"
      onFocus={(e) => e.target.select()} onBlur={(e) => save(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditing(false);
        }
      }}
      className="border-input focus:border-primary h-9 w-full min-w-0 rounded-md border bg-[var(--flow-card)] px-2.5 text-sm font-medium outline-none"
    />
  );
}

export function TriggerIssues({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-1">
      {issues.map((issue) => <IssueLine key={`${issue.trigger_id}${issue.message}`} issue={issue} />)}
    </div>
  );
}
