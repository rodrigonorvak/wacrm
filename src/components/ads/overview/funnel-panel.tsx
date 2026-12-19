'use client';

import { useState, type CSSProperties } from 'react';
import { SlidersHorizontal } from 'lucide-react';

import { stepsAvailable, STEPS, type CampaignKind, type Overview } from '@/lib/ads-overview';
import { cn } from '@/lib/utils';
import { cash, count } from './format';
import { Funnel, PIECES } from './funnel';
import { useCount } from './motion';
import styles from './overview.module.css';

const KEY = 'malybo-funil';
type Choice = Partial<Record<CampaignKind, number[]>>;

export function savedChoice(): Choice {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Choice;
    const valid = (steps: unknown) =>
      Array.isArray(steps) && steps.every((step) => Number.isInteger(step) && step >= 0 && step < 6);
    return Object.fromEntries(Object.entries(saved).filter(([, steps]) => valid(steps)));
  } catch {
    return {};
  }
}

/** The steps this person chose, limited to what there is data for. */
export function shownSteps(choice: Choice, kind: CampaignKind, hasCrm: boolean): number[] {
  const available = stepsAvailable(kind, hasCrm);
  const chosen = (choice[kind] ?? []).filter((step) => available.includes(step));
  return chosen.length >= 2 ? chosen : STEPS[kind].standard.filter((step) => available.includes(step));
}

function Total({ label, value, format, big }: { label: string; value: number; format: (value: number) => string; big?: boolean }) {
  const element = useCount(value, format);
  return (
    <div className={big ? styles.big : undefined}>
      <dt>{label}</dt>
      <dd ref={element} className="tabular-nums" />
    </div>
  );
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export function FunnelPanel({ kind, overview, currency }: { kind: CampaignKind; overview: Overview; currency: string }) {
  const [choice, setChoice] = useState<Choice>(savedChoice);
  const [editing, setEditing] = useState(false);
  const [tooFew, setTooFew] = useState(false);
  const { steps, standard, results } = STEPS[kind];
  const available = stepsAvailable(kind, overview.hasCrm);
  const shown = shownSteps(choice, kind, overview.hasCrm);
  const usual = standard.filter((step) => available.includes(step));

  const save = (next: number[] | undefined) => {
    const updated = { ...choice, [kind]: next };
    setChoice(updated);
    setTooFew(false);
    try {
      localStorage.setItem(KEY, JSON.stringify(updated));
    } catch {
      // Private window: the choice lasts until the page closes.
    }
  };
  const toggle = (step: number) => {
    const next = shown.includes(step) ? shown.filter((item) => item !== step) : [...shown, step].sort((a, b) => a - b);
    if (next.length < 2) setTooFew(true);
    else save(next);
  };

  return (
    <section className={cn('dash-panel', styles.flow)}>
      <dl className={styles.sum}>
        <Total big label="Investido" value={overview.spend} format={(value) => cash(value, currency, false)} />
        <Total label={capital(results[1])} value={overview.results} format={count} />
        {overview.results > 0 && (
          <Total
            label={`Por ${results[0]}`}
            value={overview.spend / overview.results}
            format={(value) => cash(value, currency, true)}
          />
        )}
        {(kind === 'sales' || overview.hasCrm) && (
          <Total label="Faturamento" value={overview.revenue} format={(value) => cash(value, currency, false)} />
        )}
      </dl>
      <div className={styles.head}>
        <h2 className={styles.title}>Funil</h2>
        <button
          type="button"
          className={styles.edit}
          aria-expanded={editing}
          onClick={() => {
            setEditing(!editing);
            setTooFew(false);
          }}
        >
          <SlidersHorizontal className="size-4" />
          {editing ? 'Pronto' : 'Personalizar'}
        </button>
      </div>
      <div className={cn(styles.opts, editing && styles.open)} inert={!editing}>
        <div>
          <div className={styles.chips} role="group" aria-label="Etapas do funil">
            {available.map((step) => (
              <button
                key={step}
                type="button"
                aria-pressed={shown.includes(step)}
                style={{ '--c': PIECES[step][0] } as CSSProperties}
                onClick={() => toggle(step)}
              >
                <i aria-hidden />
                {steps[step].label}
              </button>
            ))}
          </div>
          <div className={styles.hint} aria-live="polite">
            <span>
              {tooFew
                ? 'O funil precisa de pelo menos 2 etapas.'
                : `${shown.length} de ${available.length} etapas. Sua escolha fica salva.`}
            </span>
            {shown.join() !== usual.join() && (
              <button type="button" onClick={() => save(undefined)}>
                Voltar ao padrão
              </button>
            )}
          </div>
        </div>
      </div>
      <Funnel key={kind} steps={steps} values={overview.funnel} shown={shown} spend={overview.spend} currency={currency} />
      {kind !== 'sales' && !overview.hasCrm && (
        <p className={styles.note}>Qualificados, agendados e vendas aparecem quando o CRM recebe leads destes anúncios.</p>
      )}
    </section>
  );
}
