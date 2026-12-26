'use client';

/** What the board shows for "Quando…": the panel's content and the phone beside it. */

import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { conversationOf } from '@/lib/flows/conversation';
import type { ValidationIssue } from '@/lib/flows/validate';
import { ChannelMark } from './channel-icons';
import { useFlowEditor, type TriggerView } from './flow-editor-state';
import { PanelHeader, type PanelControl } from './side-panel';
import { useInstagramPosts } from './instagram-posts';
import { PhonePreview, type PhoneTab } from './phone-preview';
import { NODE_META, type BuilderNode } from './shared';
import { TriggerPicker } from './trigger-picker';
import { EditorTriggerSetup, TriggerCards, TriggerIssues, TriggerTitle, useTriggers } from './triggers';

export function useTriggerPanel({ view, panel, issues, next, onOpenStep }: {
  /** Stays set while the panel slides away. */
  view: TriggerView;
  panel: PanelControl;
  issues: ValidationIssue[];
  /** The step connected to "Então". */
  next: BuilderNode | undefined;
  onOpenStep: (key: string) => void;
}) {
  const t = useTranslations('Flows.builder');
  const { flow, state, triggerView, openTriggers } = useFlowEditor();
  const triggers = useTriggers(view);
  const instagram = flow.channel === 'instagram';
  const [tab, setTab] = useState<PhoneTab | null>(null);
  const { setup, list } = triggers;
  const account = useInstagramPosts(instagram && triggerView !== null, instagram && setup?.type === 'instagram_story_reply');
  const [tabOf, setTabOf] = useState(setup?.id);
  if (tabOf !== setup?.id) {
    setTabOf(setup?.id);
    setTab(null);
  }
  const StepIcon = next && NODE_META[next.node_type].icon;

  return {
    content: (
      <>
        <PanelHeader title={setup ? <TriggerTitle key={setup.id} trigger={setup} triggers={triggers} /> : 'Quando…'} onBack={setup ? () => openTriggers('list') : undefined} onClose={panel.onClose} className="bg-primary-soft" />
        {setup ? (
          <EditorTriggerSetup
            trigger={setup} account={account} look={setTab} issues={issues}
            bodyClassName="relative flex-1 overflow-y-auto px-5 pt-6 pb-8" footerClassName="border-border shrink-0 border-t px-5 py-3"
          />
        ) : (
          <div className="relative flex-1 overflow-y-auto px-5 pt-6 pb-8">
            <TriggerCards triggers={triggers} issues={issues} />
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
            {/* With more than one, each card shows what it needs. */}
            <TriggerIssues issues={list.length > 1 ? [] : issues} />
          </div>
        )}
      </>
    ),
    beside: (
      <>
        {panel.open && triggerView && setup && instagram && (
          <div className="flow-fade absolute inset-y-0 right-0 left-[400px] z-30 overflow-y-auto bg-[var(--flow-board)] max-lg:hidden">
            <p className="text-muted-foreground px-6 pt-5 text-sm">Visualização</p>
            <div className="px-4 pt-2 pb-8">
              <PhonePreview
                trigger={{ trigger_type: setup.type, trigger_config: setup.config }} account={account} tab={tab} onTab={setTab}
                lines={conversationOf(state.nodes, state.entry_node_id)}
              />
            </div>
          </div>
        )}
        <TriggerPicker triggers={triggers} />
      </>
    ),
  };
}
