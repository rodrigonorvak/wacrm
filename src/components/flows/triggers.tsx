'use client';

/** The "Quando…" side of a flow: its triggers, how each one is set up, and what comes next. */

import { useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  CHANNEL_TRIGGERS, addTrigger, commentConfig, currentTriggers, removeTrigger, triggerWords, type TriggerId, type TriggerState,
} from '@/lib/flows/triggers';
import type { ValidationIssue } from '@/lib/flows/validate';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChannelMark } from './channel-icons';
import { Block, CommentSetup, SetupStep, Choice, WordsField } from './comment-setup';
import { useInstagramPosts, type InstagramPosts } from './instagram-posts';
import { useFlowEditor } from './flow-editor-state';
import { IssueLine } from './validation-panel';

export const TRIGGERS: Record<TriggerId, { name: string; when: string }> = {
  instagram_comment: { name: 'Comentários na publicação ou Reel', when: 'A pessoa deixa um comentário em sua publicação ou Reel' },
  instagram_story_reply: { name: 'Resposta ao story', when: 'A pessoa responde ao seu story' },
  keyword: { name: 'Palavra na mensagem', when: 'A pessoa envia uma mensagem com a palavra' },
  first_inbound_message: { name: 'Primeira mensagem', when: 'A pessoa escreve pela primeira vez' },
};

export const triggersOf = (channel?: string) =>
  CHANNEL_TRIGGERS[channel === 'instagram' ? 'instagram' : 'whatsapp'];

/** One line under the trigger: what is set, or what is missing. */
export function triggerDetail(id: TriggerId, config: Record<string, unknown>): string {
  const words = triggerWords(config).join(', ');
  if (id === 'first_inbound_message') return 'Uma vez por pessoa';
  if (id === 'instagram_story_reply') return words || 'Qualquer resposta';
  if (id === 'keyword') return words || 'Escolha a palavra';
  const comment = commentConfig(config);
  const posts = comment.posts === 'any'
    ? 'Qualquer publicação'
    : comment.media.length > 1 ? `${comment.media.length} publicações` : comment.media.length ? '1 publicação' : 'Escolha a publicação';
  return `${posts} · ${comment.words === 'any' ? 'qualquer comentário' : words || 'escolha a palavra'}`;
}

/** Adding, removing and opening triggers, shared by the board and the list. */
export function useTriggers() {
  const { state, setState, triggerView: view, openTriggers } = useFlowEditor();
  const active = currentTriggers(state);
  return {
    active,
    // A trigger taken away (undo included) closes its form.
    setup: active.find((id) => id === view && id !== 'first_inbound_message') ?? null,
    setSetup: (id: TriggerId | null) => openTriggers(id ?? 'list'),
    picking: view === 'pick',
    setPicking: (open: boolean) => openTriggers(open ? 'pick' : 'list'),
    add: (id: TriggerId) => {
      setState((s) => ({ ...s, ...addTrigger(s, id) }));
      openTriggers(id);
    },
    remove: (id: TriggerId) => setState((s) => ({ ...s, ...removeTrigger(s, id) })),
  };
}
export type Triggers = ReturnType<typeof useTriggers>;

export function TriggerPicker({ triggers }: { triggers: Triggers }) {
  const { flow } = useFlowEditor();
  const { active, picking, setPicking, add } = triggers;
  const together = (id: TriggerId) =>
    active.length === 1 && [active[0], id].sort().join() === 'instagram_comment,keyword';
  return (
    <Dialog open={picking} onOpenChange={setPicking}>
      <DialogContent className="sm:max-w-2xl sm:rounded-xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold">Iniciar automação quando…</DialogTitle>
        </DialogHeader>
        <ul className="mt-1 flex flex-col gap-3">
          {triggersOf(flow.channel).map((id) => {
            const { name, when } = TRIGGERS[id];
            const on = active.includes(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={on}
                  onClick={() => add(id)}
                  className="border-input enabled:hover:border-primary flex w-full items-center gap-3.5 rounded-lg border px-4 py-3.5 text-left transition-colors disabled:opacity-50"
                >
                  <ChannelMark channel={flow.channel} className="size-6" />
                  <span className="min-w-0">
                    <span className="text-muted-foreground block text-xs">{name}{on && ' · já está neste fluxo'}</span>
                    <span className="mt-0.5 block text-[15px] font-medium">{when}</span>
                    {!on && active.length > 0 && !together(id) && <span className="text-muted-foreground mt-0.5 block text-xs">Entra no lugar do gatilho atual</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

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

export function TriggerCards({ triggers }: { triggers: Triggers }) {
  const { state, flow } = useFlowEditor();
  return (
    <div className="flex flex-col gap-3">
      {triggers.active.map((id) => {
        const { name, when } = TRIGGERS[id];
        const opens = id !== 'first_inbound_message';
        return (
          <div key={id} className="border-input relative rounded-lg border">
            <button
              type="button"
              disabled={!opens}
              onClick={() => triggers.setSetup(id)}
              className="enabled:hover:bg-muted/60 flex w-full gap-3 rounded-lg py-3 pr-11 pl-3.5 text-left"
            >
              <ChannelMark channel={flow.channel} className="mt-0.5 size-[18px]" />
              <span className="min-w-0">
                <span className="text-muted-foreground block text-xs">{name}</span>
                <span className="mt-0.5 block text-sm leading-snug">{when}</span>
                <span className="text-muted-foreground mt-1.5 block text-xs">{triggerDetail(id, state.trigger_config)}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => triggers.remove(id)}
              aria-label={`Remover: ${name}`}
              title="Remover gatilho"
              className="text-muted-foreground hover:bg-muted hover:text-foreground absolute top-2 right-2 flex size-8 items-center justify-center rounded-md"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
      <NewTriggerButton onClick={() => triggers.setPicking(true)} />
    </div>
  );
}

/** Form of one trigger. */
export function TriggerSetup({ id, value, onChange, account }: {
  id: TriggerId;
  value: TriggerState;
  onChange: (config: Record<string, unknown>) => void;
  account: InstagramPosts;
}) {
  const words = triggerWords(value.trigger_config);
  if (id === 'instagram_comment') return <CommentSetup config={commentConfig(value.trigger_config)} onChange={onChange} account={account} />;
  if (id === 'instagram_story_reply') return <StorySetup words={words} onChange={(keywords) => onChange({ keywords })} />;
  return (
    <SetupStep title="Quando alguém enviar uma mensagem com">
      <Block>
        <p className="mb-2.5 text-sm">uma palavra ou expressão específica</p>
        <WordsField words={words} onChange={(keywords) => onChange({ keywords })} examples={['Quero', 'Link', 'Preço']} />
        {value.trigger_type === 'instagram_comment' && (
          <p className="text-muted-foreground mt-2 text-xs">São as mesmas palavras do comentário.</p>
        )}
      </Block>
    </SetupStep>
  );
}

function StorySetup({ words, onChange }: { words: string[]; onChange: (words: string[]) => void }) {
  const [chosen, setChosen] = useState(words.length > 0);
  return (
    <SetupStep title="Quando alguém responder a um story com">
      <Choice
        name="story" checked={!chosen} label="qualquer mensagem"
        onSelect={() => {
          setChosen(false);
          onChange([]);
        }}
      />
      <Choice name="story" checked={chosen} onSelect={() => setChosen(true)} label="uma palavra ou expressão específica">
        <WordsField words={words} onChange={onChange} examples={['Quero', 'Link', 'Preço']} />
      </Choice>
    </SetupStep>
  );
}

/** Setup tied to the flow being edited. */
export function EditorTriggerSetup({ id, account }: { id: TriggerId; account: InstagramPosts }) {
  const { state, setState } = useFlowEditor();
  return (
    <TriggerSetup
      key={id} id={id} value={state} account={account}
      onChange={(patch) => setState((s) => ({ ...s, trigger_config: { ...s.trigger_config, ...patch } }))}
    />
  );
}

/** The same settings in the list view, without the board around. */
export function TriggerSection({ issues }: { issues: ValidationIssue[] }) {
  const triggers = useTriggers();
  const { setup } = triggers;
  const account = useInstagramPosts(setup === 'instagram_comment');
  return (
    <section className="bg-card rounded-2xl p-5">
      <div className="mb-4 flex min-h-8 items-center gap-2">
        {setup && (
          <button type="button" onClick={() => triggers.setSetup(null)} aria-label="Voltar" className="hover:bg-muted -ml-2 flex size-9 items-center justify-center rounded-md">
            <ChevronLeft className="size-5" />
          </button>
        )}
        <h2 className="text-base font-semibold">{setup ? TRIGGERS[setup].name : 'Quando…'}</h2>
      </div>
      {setup ? <EditorTriggerSetup id={setup} account={account} /> : <TriggerCards triggers={triggers} />}
      <TriggerIssues issues={issues} />
      <TriggerPicker triggers={triggers} />
    </section>
  );
}

export function TriggerIssues({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-1">
      {issues.map((issue) => <IssueLine key={issue.message} issue={issue} />)}
    </div>
  );
}

