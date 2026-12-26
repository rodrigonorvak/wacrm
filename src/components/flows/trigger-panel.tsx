'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import type { ValidationIssue } from '@/lib/flows/validate';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useFlowEditor, type BuilderState } from './flow-editor-state';
import { IssueLine } from './validation-panel';

function KeywordsInput({
  keywords,
  onChange,
  t,
}: {
  keywords: string[];
  onChange: (keywords: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [draft, setDraft] = useState(keywords.join(', '));

  function commit() {
    const parsed = draft
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    setDraft(parsed.join(', '));
    onChange(parsed);
  }

  return (
    <Input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
      placeholder={t('keywordsPlaceholder')}
      className="bg-muted"
    />
  );
}


export function TriggerPanel({
  state,
  setState,
  triggerIssues,
  t,
  bare = false,
}: {
  state: BuilderState;
  setState: React.Dispatch<React.SetStateAction<BuilderState>>;
  triggerIssues: ValidationIssue[];
  t: ReturnType<typeof useTranslations>;
  /** Inside the canvas side panel: one column, no card around it. */
  bare?: boolean;
}) {
  const { historyKey } = useFlowEditor();
  return (
    <section className={bare ? undefined : 'bg-card rounded-3xl p-5'}>
      {!bare && (
        <h2 className="text-foreground mb-3 text-base font-semibold">{t('triggerTitle')}</h2>
      )}
      <div className={cn('grid grid-cols-1 gap-3', !bare && 'md:grid-cols-2')}>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t('whenLabel')}
          </label>
          <Select
            value={state.trigger_type}
            onValueChange={(v) =>
              setState((s) => ({
                ...s,
                trigger_type: v as BuilderState['trigger_type'],
                trigger_config:
                  v === 'keyword' ? { keywords: [] } : v === 'manual' ? {} : {},
              }))
            }
          >
            <SelectTrigger className="w-full min-w-0">
              <SelectValue>
                {t(
                  state.trigger_type === 'keyword'
                    ? 'triggerKeywordTitle'
                    : state.trigger_type === 'manual'
                      ? 'triggerManualTitle'
                      : 'triggerFirstInboundTitle'
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="keyword">
                {t('triggerKeywordTitle')}
              </SelectItem>
              <SelectItem value="first_inbound_message">
                {t('triggerFirstInboundTitle')}
              </SelectItem>
              <SelectItem value="manual">
                {t('triggerManualTitle')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        {state.trigger_type === 'keyword' && (
          <div>
            <label className="text-muted-foreground mb-1 block text-[13px]">
              {t('keywordsLabel')}
            </label>
            <KeywordsInput
              key={historyKey}
              keywords={
                Array.isArray(state.trigger_config.keywords)
                  ? (state.trigger_config.keywords as string[])
                  : []
              }
              onChange={(keywords) =>
                setState((s) => ({
                  ...s,
                  trigger_config: { ...s.trigger_config, keywords },
                }))
              }
              t={t}
            />
          </div>
        )}
      </div>
      {triggerIssues.length > 0 && (
        <div className="mt-3 flex flex-col gap-1">
          {triggerIssues.map((i, ix) => (
            <IssueLine key={ix} issue={i} />
          ))}
        </div>
      )}
    </section>
  );
}
