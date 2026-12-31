'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Loader2, Pause, Play, Wallet } from 'lucide-react';

import { countOf, money } from '@/components/admin/ads-table';
import { Skeleton } from '@/components/dashboard/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsPhone } from '@/hooks/use-is-phone';
import { changeText, parseAmount, planStep, type Wanted } from '@/lib/ads-budget';
import type { ControlAction, ControlChange, ControlLevel, ControlState } from '@/lib/ads-control';
import { statusOf } from '@/lib/ads-table';
import { mapPool } from '@/lib/map-pool';
import { cn } from '@/lib/utils';

export interface ControlItem {
  level: ControlLevel;
  id: string;
  accountId: string;
  name: string;
}

/** Each one is read and changed on Meta by itself, so there is a limit per turn. */
export const MAX_ITEMS = 50;

interface Read {
  state?: ControlState;
  changes?: ControlChange[] | null;
  error?: string;
}
type Outcome = { ok: true } | { ok: false; message: string };
type Stage = 'pick' | 'budget' | 'confirm' | 'running' | 'done';

const URL_ = '/api/platform-admin/ads/control';
const VERB: Record<ControlAction, string> = { pause: 'Pausar', activate: 'Ativar', budget: 'Mudar orçamento de' };
const PAST: Record<ControlAction, [string, string]> = {
  pause: ['pausou', 'Pausar'],
  activate: ['ativou', 'Ativar'],
  budget: ['mudou o orçamento', 'Mudar orçamento'],
};
const DOT = { active: 'bg-emerald-500', paused: 'bg-muted-foreground/40', issue: 'bg-amber-500', other: 'bg-muted-foreground/40' };

const cash = (state: ControlState, value: number) => money(value / state.units, state.currency);
const per = (state: ControlState) => (state.budget?.kind === 'lifetime' ? 'no total' : 'por dia');

/** Pauses, turns on or changes the budget of one or many, always with a check before. */
export function AdsControlSheet({
  items,
  open,
  onOpenChange,
  onChanged,
}: {
  items: ControlItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What changed on Meta, as it is now. Not `complete` when some answer was missing. */
  onChanged: (states: ControlState[], complete: boolean) => void;
}) {
  const isPhone = useIsPhone();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <SheetContent
        side={isPhone ? 'bottom' : 'right'}
        showCloseButton={!busy}
        className={cn('gap-0', isPhone && 'max-h-[92dvh]')}
      >
        {items.length > 0 && (
          <Control
            key={items.map((item) => item.id).join()}
            items={items}
            onBusy={setBusy}
            onClose={() => onOpenChange(false)}
            onChanged={onChanged}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Control({
  items,
  onBusy,
  onClose,
  onChanged,
}: {
  items: ControlItem[];
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  onChanged: (states: ControlState[], complete: boolean) => void;
}) {
  const [reads, setReads] = useState<Record<string, Read>>({});
  const [stage, setStage] = useState<Stage>('pick');
  const [action, setAction] = useState<ControlAction>('pause');
  const [typed, setTyped] = useState('');
  const [byPercent, setByPercent] = useState(items.length > 1);
  const [down, setDown] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void mapPool(items, 5, async (item) => {
      const query = new URLSearchParams({ level: item.level, id: item.id, account: item.accountId });
      const response = await fetch(`${URL_}?${query}`, { cache: 'no-store' }).catch(() => null);
      const data = await response?.json().catch(() => null);
      setReads((current) => ({
        ...current,
        [item.id]:
          response?.ok && data ? data : { error: data?.error ?? 'Não foi possível ler agora. Feche e tente de novo.' },
      }));
    });
  }, [items]);

  const { level } = items[0];
  const single = items.length === 1;
  const loading = items.some((item) => !reads[item.id]);
  const states = items.flatMap((item) => reads[item.id]?.state ?? []);
  const withBudget = states.filter((state) => state.budget);
  // One amount only makes sense for the same currency and the same kind.
  const sameKind = new Set(withBudget.map((state) => `${state.currency}|${state.budget!.kind}`)).size <= 1;
  const percentMode = byPercent || !sameKind;

  const number = parseAmount(typed);
  const wanted: Wanted | null =
    action !== 'budget'
      ? { action }
      : number === null
        ? null
        : percentMode
          ? { action, percent: down ? -number : number }
          : { action, amount: number };
  const steps = wanted ? states.map((state) => ({ state, step: planStep(state, wanted) })) : [];
  const going = steps.filter(({ step }) => step.skip === null);
  const staying = steps.filter(({ step }) => step.skip !== null);

  const choose = (next: ControlAction) => {
    setAction(next);
    setTyped('');
    setStage(next === 'budget' ? 'budget' : 'confirm');
  };

  const run = async () => {
    setStage('running');
    setOutcomes({});
    onBusy(true);
    const changed: ControlState[] = [];
    await mapPool(going, 3, async ({ state, step }) => {
      const value = step.skip === null ? step.value : null;
      const response = await fetch(URL_, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          level: state.level,
          id: state.id,
          account: state.accountId,
          action,
          ...(value === null ? {} : { value, expected: state.budget?.value }),
        }),
      }).catch(() => null);
      const data = await response?.json().catch(() => null);
      const ok = !!response?.ok && !!data?.state;
      if (ok) changed.push(data.state);
      setOutcomes((current) => ({
        ...current,
        [state.id]: ok
          ? { ok: true }
          : { ok: false, message: data?.error ?? 'Sem resposta. Pode ter sido feito: confira antes de repetir.' },
      }));
    });
    onBusy(false);
    setStage('done');
    // Also with failures: a lost answer may have worked, so the screen reads it all again.
    onChanged(changed, changed.length === going.length);
  };

  const title =
    stage === 'pick' || stage === 'budget'
      ? single
        ? items[0].name
        : countOf(items.length, level)
      : stage === 'confirm'
        ? `${VERB[action]} ${countOf(going.length, level)}?`
        : stage === 'running'
          ? 'Alterando na Meta'
          : doneTitle(going.map(({ state }) => outcomes[state.id]));

  return (
    <>
      <SheetHeader>
        <SheetTitle className="line-clamp-3 break-words">{title}</SheetTitle>
      </SheetHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-2">
        {stage === 'pick' && (
          <>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <Line key={item.id} name={single ? null : item.name}>
                  <Now read={reads[item.id]} level={level} />
                </Line>
              ))}
            </ul>
            {single && <History read={reads[items[0].id]} />}
          </>
        )}

        {stage === 'budget' && (
          <div className="space-y-4 pb-2">
            {!single && sameKind && (
              <Choice
                label="Como mudar"
                options={[
                  ['Por porcentagem', byPercent, () => setByPercent(true)],
                  ['Mesmo valor', !byPercent, () => setByPercent(false)],
                ]}
                onPick={() => setTyped('')}
              />
            )}
            {percentMode && (
              <Choice
                label="Aumentar ou diminuir"
                options={[
                  ['Aumentar', !down, () => setDown(false)],
                  ['Diminuir', down, () => setDown(true)],
                ]}
              />
            )}
            <label className="block">
              <span className="text-[13px] text-muted-foreground">
                {percentMode
                  ? 'Quantos por cento'
                  : `Novo valor ${withBudget[0] ? per(withBudget[0]) : ''}${withBudget[0] ? ` em ${withBudget[0].currency}` : ''}`}
              </span>
              <Input
                autoFocus
                inputMode="decimal"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={percentMode ? '20' : '50,00'}
                className="mt-1.5 h-12 text-[18px] font-semibold tabular-nums"
              />
            </label>
            {typed && !wanted && <p className="text-[13px] text-red-600">Digite um valor, como 20 ou 50,00.</p>}
            {wanted ? (
              <Plan steps={steps} single={single} />
            ) : (
              <ul className="divide-y divide-border">
                {withBudget.map((state) => (
                  <Line key={state.id} name={single ? null : state.name}>
                    <span className="tabular-nums">
                      Hoje {cash(state, state.budget!.value)} {per(state)}
                    </span>
                  </Line>
                ))}
              </ul>
            )}
          </div>
        )}

        {stage === 'confirm' && (
          <div className="space-y-4">
            <Plan steps={going} single={false} action={action} />
            {action === 'activate' && (
              <p className="text-[13px] text-muted-foreground">Ao ativar, a Meta volta a gastar o orçamento.</p>
            )}
            {staying.length > 0 && (
              <div>
                <p className="text-[13px] font-medium text-foreground">Ficam como estão</p>
                <Plan steps={staying} single={false} action={action} />
              </div>
            )}
          </div>
        )}

        {(stage === 'running' || stage === 'done') && (
          <ul className="divide-y divide-border" aria-live="polite">
            {going.map(({ state }) => {
              const outcome = outcomes[state.id];
              return (
                <li key={state.id} className="flex items-start gap-3 py-3">
                  <span className="mt-0.5 shrink-0">
                    {!outcome ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : outcome.ok ? (
                      <Check className="size-4 text-emerald-600" />
                    ) : (
                      <CircleAlert className="size-4 text-amber-600" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[15px] font-medium break-words text-foreground">{state.name}</span>
                    {outcome && !outcome.ok && (
                      <span className="mt-0.5 block text-[13px] break-words text-muted-foreground">{outcome.message}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <SheetFooter className="border-t border-border">
        {stage === 'pick' &&
          (loading ? (
            <p className="flex h-11 items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Lendo na Meta
            </p>
          ) : (
            <Actions states={states} level={level} single={single} onChoose={choose} />
          ))}
        {stage === 'budget' && (
          <Pair
            back={() => setStage('pick')}
            next={<Button className="h-11 flex-1" disabled={going.length === 0} onClick={() => setStage('confirm')}>Continuar</Button>}
          />
        )}
        {stage === 'confirm' && (
          <Pair
            back={() => setStage(action === 'budget' ? 'budget' : 'pick')}
            next={<Button className="h-11 flex-1" disabled={going.length === 0} onClick={() => void run()}>{PAST[action][1]}</Button>}
          />
        )}
        {stage === 'running' && <p className="text-center text-muted-foreground">Não feche esta tela.</p>}
        {stage === 'done' && (
          <Button className="h-11" onClick={onClose}>
            Fechar
          </Button>
        )}
      </SheetFooter>
    </>
  );
}

function doneTitle(outcomes: (Outcome | undefined)[]) {
  const failed = outcomes.filter((outcome) => !outcome?.ok).length;
  if (failed === 0) return 'Pronto';
  return failed === outcomes.length ? 'Não deu certo' : `${outcomes.length - failed} de ${outcomes.length} alterados`;
}

function Pair({ back, next }: { back: () => void; next: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <Button variant="outline" className="h-11 flex-1" onClick={back}>
        Voltar
      </Button>
      {next}
    </div>
  );
}

/** Only what can be done to at least one of them. */
function Actions({
  states,
  level,
  single,
  onChoose,
}: {
  states: ControlState[];
  level: ControlLevel;
  single: boolean;
  onChoose: (action: ControlAction) => void;
}) {
  const can = states.filter((state) => state.canChange);
  const options = [
    { action: 'pause' as const, label: 'Pausar', icon: Pause, total: can.filter((state) => state.on === true).length },
    { action: 'activate' as const, label: 'Ativar', icon: Play, total: can.filter((state) => state.on === false).length },
    { action: 'budget' as const, label: 'Orçamento', icon: Wallet, total: can.filter((state) => state.budget).length },
  ].filter((option) => option.total > 0);
  const noBudget = level !== 'ad' && can.length > 0 && !can.some((state) => state.budget);
  return (
    <>
      {options.length > 0 && (
        <div className="flex gap-2">
          {options.map(({ action, label, icon: Icon, total }) => (
            <Button key={action} variant="outline" className="h-11 min-w-0 flex-1 px-2" onClick={() => onChoose(action)}>
              {single && <Icon className="mr-1.5 size-4 shrink-0" />}
              {label}
              {!single && total < states.length && ` (${total})`}
            </Button>
          ))}
        </div>
      )}
      {noBudget && (
        <p className="text-center text-[13px] text-muted-foreground">
          {level === 'campaign' ? 'O orçamento fica nos conjuntos.' : 'O orçamento fica na campanha.'}
        </p>
      )}
      {options.length === 0 && !noBudget && (
        <p className="text-center text-[13px] text-muted-foreground">Nada pode ser alterado aqui.</p>
      )}
    </>
  );
}

function Choice({
  label,
  options,
  onPick,
}: {
  label: string;
  options: [string, boolean, () => void][];
  onPick?: () => void;
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1">
      {options.map(([text, on, pick]) => (
        <button
          key={text}
          type="button"
          aria-pressed={on}
          onClick={() => {
            pick();
            onPick?.();
          }}
          className={cn(
            'min-h-10 rounded-lg px-2 text-[14px] font-medium',
            on ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Line({ name, children }: { name: string | null; children: React.ReactNode }) {
  return (
    <li className="py-3">
      {name && <p className="line-clamp-2 text-[15px] font-medium break-words text-foreground">{name}</p>}
      <div className={cn('text-[14px] text-muted-foreground', name && 'mt-0.5')}>{children}</div>
    </li>
  );
}

function Now({ read, level }: { read: Read | undefined; level: ControlLevel }) {
  if (!read) return <Skeleton className="h-5 w-40" />;
  const { state } = read;
  if (!state) return <span className="text-amber-700">{read.error}</span>;
  const status = statusOf(state, level);
  return (
    <>
      <span className="flex flex-wrap items-center gap-x-1.5 tabular-nums">
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[status.group])} />
        {status.label}
        {state.budget && ` · ${cash(state, state.budget.value)} ${per(state)}`}
      </span>
      {!state.canChange && (
        <span className="mt-1 block text-[13px] text-amber-700">
          Sem permissão de alterar. O dono precisa conectar este portfólio de novo.
        </span>
      )}
    </>
  );
}

/** What each one has now and what it will have. */
function Plan({
  steps,
  single,
  action = 'budget',
}: {
  steps: { state: ControlState; step: ReturnType<typeof planStep> }[];
  single: boolean;
  action?: ControlAction;
}) {
  return (
    <ul className="divide-y divide-border">
      {steps.map(({ state, step }) => (
        <Line key={state.id} name={single ? null : state.name}>
          {step.skip !== null ? (
            step.skip
          ) : step.value === null || !state.budget ? (
            action === 'activate' ? 'De pausado para ativo' : 'De ativo para pausado'
          ) : (
            <span className="tabular-nums">
              {cash(state, state.budget.value)} →{' '}
              <b className="text-[17px] font-semibold text-foreground">{cash(state, step.value)}</b> {per(state)}
              {changeText(state.budget.value, step.value) && ` (${changeText(state.budget.value, step.value)})`}
            </span>
          )}
        </Line>
      ))}
    </ul>
  );
}

function History({ read }: { read: Read | undefined }) {
  if (!read?.state || !read.changes?.length) return null;
  const { state, changes } = read;
  return (
    <div className="border-t border-border pt-4">
      <p className="text-[13px] font-medium text-foreground">Últimas mudanças pelo CRM</p>
      <ul className="mt-2 space-y-2 text-[13px] text-muted-foreground">
        {changes.map((change) => (
          <li key={change.id} className="tabular-nums">
            {new Date(change.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            {' · '}
            {change.by ?? 'Agente'} {PAST[change.action][0]}
            {change.after !== null &&
              (change.before !== null
                ? ` de ${cash(state, change.before)} para ${cash(state, change.after)}`
                : ` para ${cash(state, change.after)}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}
