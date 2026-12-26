'use client';

/** A trigger set up one question at a time, ending in a numbered summary. */

import { useState } from 'react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface WizardStep {
  title: string;
  /** The answer, as the summary shows it. */
  value: string;
  ready: boolean;
  body: React.ReactNode;
  /** Shows the matching place on the phone. */
  look: () => void;
  /** On Continuar: writes down an answer that was only accepted as it came. */
  leave?: () => void;
}

export function SetupWizard({ steps, fresh, onSaved, issues, bodyClassName, footerClassName }: {
  steps: WizardStep[];
  /** Just added: goes through the questions even when they have an answer. */
  fresh?: boolean;
  /** Only for triggers with a single step, which have no summary. */
  onSaved: () => void;
  issues?: React.ReactNode;
  bodyClassName?: string;
  footerClassName?: string;
}) {
  // What is already answered opens on the summary.
  const [at, setAt] = useState<number | null>(() =>
    steps.length > 1 && !fresh && steps.every((step) => step.ready) ? null : 0
  );
  const go = (index: number | null) => {
    setAt(index);
    if (index !== null) steps[index].look();
  };

  if (at === null) {
    return (
      <div className={bodyClassName}>
        <ol className="flow-in flex flex-col gap-3">
          {steps.map(({ title, value, look, ready }, i) => (
            <li key={title} className="border-input rounded-lg border px-4 py-3.5" onClick={look}>
              <div className="flex items-start gap-3">
                <span className="bg-primary-soft text-primary flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-muted-foreground text-[13px] leading-snug">{title}</p>
                  <p className={cn('mt-1 text-sm break-words', !ready && 'text-[var(--flow-no)]')}>{value}</p>
                </div>
                <button
                  type="button" aria-label={`Editar: ${title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    go(i);
                  }}
                  className="text-primary -my-1.5 -mr-2 min-h-9 px-2 text-sm hover:underline"
                >
                  Editar
                </button>
              </div>
            </li>
          ))}
        </ol>
        {issues}
      </div>
    );
  }

  const step = steps[at];
  const last = at === steps.length - 1;
  return (
    <>
      <div className={bodyClassName}>
        {steps.length > 1 && (
          <div className="mb-6">
            <p className="text-muted-foreground mb-2 text-[13px] tabular-nums">Etapa {at + 1} de {steps.length}</p>
            <div className="h-1 overflow-hidden rounded-full bg-[var(--flow-block)]">
              <div className="bg-primary h-full origin-left transition-transform duration-300 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${(at + 1) / steps.length})` }} />
            </div>
          </div>
        )}
        <div key={at} className="flow-in" onClickCapture={step.look} onFocusCapture={step.look}>
          <h3 className="mb-3.5 text-[19px] leading-snug font-semibold text-balance">{step.title}</h3>
          <div className="flex flex-col gap-2">{step.body}</div>
        </div>
      </div>
      <footer className={cn('flex items-center gap-2', at > 0 ? 'justify-between' : 'justify-end', footerClassName)}>
        {at > 0 && <Button variant="ghost" onClick={() => go(at - 1)}>Voltar</Button>}
        <Button
          disabled={!step.ready} className="min-w-28"
          onClick={() => {
            step.leave?.();
            if (!last) go(at + 1);
            else if (steps.length > 1) setAt(null);
            else onSaved();
          }}
        >
          {last ? 'Salvar' : 'Continuar'}
        </Button>
      </footer>
    </>
  );
}
