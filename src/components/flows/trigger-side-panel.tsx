'use client';

/** The board's "Quando…" panel, with the phone beside it while a trigger is set up. */

import { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { conversationOf } from '@/lib/flows/conversation';
import type { ValidationIssue } from '@/lib/flows/validate';
import { ChannelMark } from './channel-icons';
import { useFlowEditor } from './flow-editor-state';
import { useInstagramPosts } from './instagram-posts';
import { PhonePreview, type PhoneTab } from './phone-preview';
import { NODE_META, type BuilderNode } from './shared';
import { EditorTriggerSetup, TRIGGERS, TriggerCards, TriggerIssues, TriggerPicker, useTriggers } from './triggers';

export function TriggerSidePanel({ issues, next, onOpenStep }: {
  issues: ValidationIssue[];
  /** The step connected to "Então". */
  next: BuilderNode | undefined;
  onOpenStep: (key: string) => void;
}) {
  const t = useTranslations('Flows.builder');
  const { flow, state, triggerView, openTriggers } = useFlowEditor();
  const triggers = useTriggers();
  const instagram = flow.channel === 'instagram';
  const account = useInstagramPosts(instagram && triggerView !== null);
  const [tab, setTab] = useState<PhoneTab | null>(null);
  if (!triggerView) return null;
  const { setup } = triggers;
  const close = () => openTriggers(null);
  const StepIcon = next && NODE_META[next.node_type].icon;
  const headerButton = 'hover:bg-foreground/5 absolute top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md';

  return (
    <>
      <aside
        aria-label="Gatilhos"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.defaultPrevented) close();
        }}
        className="absolute inset-y-0 left-0 z-10 flex w-full max-w-[400px] flex-col bg-[var(--flow-card)] shadow-[8px_0_28px_rgb(15_23_42_/_10%)]"
      >
        <header className="bg-primary-soft relative flex h-14 shrink-0 items-center justify-center px-14">
          {setup && <button type="button" onClick={() => openTriggers('list')} aria-label="Voltar" className={`${headerButton} left-2.5`}><ChevronLeft className="size-5" /></button>}
          <h2 className="truncate text-base font-semibold">{setup ? TRIGGERS[setup].name : 'Quando…'}</h2>
          <button type="button" onClick={close} aria-label={t('closePanel')} className={`${headerButton} right-2.5`}><X className="size-[18px]" /></button>
        </header>
        <div className="relative flex-1 overflow-y-auto px-5 pt-6 pb-8">
          {setup ? <EditorTriggerSetup id={setup} account={account} /> : (
            <>
              <TriggerCards triggers={triggers} />
              {next && StepIcon && (
                <div className="border-border mt-7 border-t pt-6">
                  <h3 className="mb-3 text-[15px] font-medium">Então…</h3>
                  <button
                    type="button" onClick={() => onOpenStep(next.node_key)}
                    className="border-input hover:border-primary flex w-full items-center gap-3 rounded-lg border px-3.5 py-3 text-left text-sm transition-colors"
                  >
                    {NODE_META[next.node_type].category === 'messaging'
                      ? <ChannelMark channel={flow.channel} className="size-8" />
                      : <StepIcon className="size-5 shrink-0" aria-hidden />}
                    <span className="flex-1">{t(`nodes.${next.node_type}.label`)}</span>
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                  </button>
                </div>
              )}
            </>
          )}
          <TriggerIssues issues={issues} />
        </div>
      </aside>
      {setup && instagram && (
        <div className="absolute inset-y-0 right-0 left-[400px] z-10 overflow-y-auto bg-[var(--flow-board)] max-lg:hidden">
          <p className="text-muted-foreground px-6 pt-5 text-sm">Visualização</p>
          <div className="px-4 pt-2 pb-8">
            <PhonePreview
              trigger={{ ...state, trigger_type: setup }} account={account} tab={tab} onTab={setTab}
              lines={conversationOf(state.nodes, state.entry_node_id)}
            />
          </div>
        </div>
      )}
      <TriggerPicker triggers={triggers} />
    </>
  );
}
