'use client';

/** The steps that decide the way: condition, randomizer, delay, another automation, AI and the note of the board. */

import { useState } from 'react';
import { AtSign, BadgeCheck, Braces, Clock, Contact, ExternalLink, Kanban, Loader2, MessageSquareText, Plus, SquarePen, Star, Tag, Trash2, UserCheck, UserRoundPlus, Users, X, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';
import { companyHeaders } from '@/lib/company-header';
import { MAX_CONDITIONS, SYSTEM_FIELDS } from '@/lib/flows/contact-trigger';
import {
  AI_CONTEXT_MAX, AI_GOAL_MAX, MAX_AI_REPLIES, MAX_COLLECT, MAX_PATHS, NOTE_MAX, NOTE_SIZE, SUBJECT_KIND, WEEKDAYS,
  aiStepOf, evenPaths, noteOf, pathName, randomizerOf, setPercent, stepConditions, type AiCollect, type ConditionSubjectId, type NoteConfig, type StepCondition,
} from '@/lib/flows/logic';
import { newId } from '@/lib/flows/message';
import type { SystemField, WaitNodeConfig, WaitUnit } from '@/lib/flows/types';
import { Button } from '@/components/ui/button';
import { ChannelIcon } from '../channel-icons';
import { Block, Choice, FIELD, Toggle } from '../comment-setup';
import { noTags, Pick } from '../contact-forms';
import { useFlowEditor } from '../flow-editor-state';
import { GONE, SUBJECTS } from '../logic-text';
import { PickerIcon, PickerWindow, type PickerItem } from '../picker-window';
import { nodeColors, type BuilderNode } from '../shared';
import { FieldPick, varName } from './actions-form';
import { ADD } from './message-buttons';
import { useAnswerNames } from './message-text';
import { Choose, Label, Problems, TOOL } from './parts';
import { ExitTarget, StepTarget } from './step-target';

const useProblems = (step: string) => {
  const { issues } = useFlowEditor();
  return (...fields: string[]) => issues.filter((issue) => issue.node_key === step && issue.severity === 'error' && fields.includes(issue.field ?? ''));
};
const Warnings = ({ step }: { step: string }) => {
  const { issues } = useFlowEditor();
  const list = issues.filter((issue) => issue.node_key === step && issue.severity === 'warning' && issue.field);
  return list.map(({ message }) => <p key={message} className="text-muted-foreground text-xs leading-relaxed">{message}</p>);
};
const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-muted-foreground text-xs leading-relaxed">{children}</p>;
const Next = ({ children }: { children: React.ReactNode }) => (
  <div className="border-border mt-2 border-t pt-4"><h3 className="mb-2 text-sm font-medium">Próximo passo</h3>{children}</div>
);

// ---- Condition ----

const SUBJECT_ICON: Record<ConditionSubjectId, LucideIcon> = {
  tag: Tag, custom_field: SquarePen, system_field: Contact, var: Braces, deal_stage: Kanban, last_message: Clock, window_open: MessageSquareText,
  ig_follows: UserCheck, ig_followed: UserRoundPlus, ig_verified: BadgeCheck, ig_followers: Users,
};
const IG: ConditionSubjectId[] = ['ig_follows', 'ig_followed', 'ig_verified', 'ig_followers'];
const YES_NO: Partial<Record<ConditionSubjectId, [string, string]>> = {
  tag: ['está no contato', 'não está no contato'], deal_stage: ['tem negócio aberto nela', 'não tem negócio aberto nela'],
};
const TEXT_OPERATORS: [StepCondition['operator'], string][] = [
  ['equals', 'é igual a'], ['not_equals', 'é diferente de'], ['contains', 'contém'], ['greater', 'é maior que'], ['less', 'é menor que'],
  ['present', 'está preenchido'], ['absent', 'está vazio'],
];
const newCondition = (subject: ConditionSubjectId, key: string): StepCondition =>
  subject === 'last_message' ? { subject, key: 'hours', operator: 'less', value: '24' }
    : { subject, key, operator: SUBJECT_KIND[subject] === 'yes' ? 'present' : SUBJECT_KIND[subject] === 'number' ? 'greater' : 'equals' };

export function ConditionForm({ node }: { node: BuilderNode }) {
  const { flow, contactOptions, updateNodeConfig } = useFlowEditor();
  const answers = useAnswerNames();
  const step = node.node_key;
  const { match, conditions, true_next, false_next } = stepConditions(node.config);
  const problems = useProblems(step);
  const [picking, setPicking] = useState(false);
  const [touched, setTouched] = useState(conditions.length > 0);
  const instagram = flow.channel === 'instagram';
  // Also rewrites a step made when there was only one condition.
  const set = (next: StepCondition[], how = match) => updateNodeConfig(step, { conditions: next, match: how });
  const edit = (at: number, patch: Partial<StepCondition>) => set(conditions.map((item, i) => (i === at ? { ...item, ...patch } : item)));
  const color = nodeColors('condition').solid;
  const item = (subject: ConditionSubjectId, key = '', title = SUBJECTS[subject]): PickerItem => ({ id: `${subject}:${key}`, title, icon: <PickerIcon icon={SUBJECT_ICON[subject]} color={color} /> });
  const icon = (Icon: LucideIcon) => <Icon className="size-5 p-px" strokeWidth={1.8} aria-hidden />;
  const nameOf = ({ subject, key }: StepCondition) =>
    subject === 'custom_field' ? contactOptions.nameOf(key) ?? (contactOptions.loading ? '' : GONE) : subject === 'system_field' ? SYSTEM_FIELDS[key as SystemField] : subject === 'var' && key ? key : SUBJECTS[subject];
  return (
    <div className="flex flex-col gap-3">
      {conditions.length > 1 && (
        <Choose label="Quantas precisam ser verdade" value={match} options={[['all', 'Todas precisam ser verdade'], ['any', 'Basta uma ser verdade']]} onChange={(how) => set(conditions, how)} />
      )}
      {conditions.length === 0 && <p className="text-muted-foreground text-[13px] leading-relaxed">O fluxo confere a condição e segue por um caminho ou pelo outro.</p>}
      <div className="flex flex-col gap-2" onBlur={() => setTouched(true)}>
        {conditions.map((condition, i) => (
          <div key={`${i}:${condition.subject}`} className="flow-in">
            <Block>
              <div className="mb-2 flex min-h-8 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">{nameOf(condition)}</span>
                <button type="button" onClick={() => set(conditions.filter((_, at) => at !== i))} aria-label={`Remover condição: ${nameOf(condition)}`} className="text-muted-foreground hover:text-foreground -mr-1 flex size-8 items-center justify-center"><Trash2 className="size-4" /></button>
              </div>
              <ConditionFields condition={condition} onChange={(patch) => edit(i, patch)} />
            </Block>
          </div>
        ))}
      </div>
      {touched && conditions.length > 0 && <Problems list={problems('conditions')} />}
      {conditions.length < MAX_CONDITIONS && <button type="button" className={ADD} onClick={() => setPicking(true)}><Plus className="size-4" /> Adicionar condição</button>}
      <PickerWindow
        open={picking} onOpenChange={setPicking} title="Escolha uma condição" search="Buscar condição"
        onPick={(id) => {
          const at = id.indexOf(':');
          set([...conditions, newCondition(id.slice(0, at) as ConditionSubjectId, id.slice(at + 1))]);
          setTouched(false);
          setPicking(false);
        }}
        categories={[
          { id: 'best', name: 'Recomendados', about: 'As mais usadas em fluxos.', icon: icon(Star), items: [item('tag'), ...(instagram ? [item('ig_follows')] : []), item('last_message'), item('window_open'), item('deal_stage')] },
          ...(instagram ? [{ id: 'ig', name: 'Instagram', about: 'O CRM pergunta ao Instagram na hora. Só funciona depois que a pessoa escreve ou toca em um botão.', icon: <ChannelIcon channel="instagram" className="size-5 p-px" />, items: IG.map((id) => item(id)) }] : []),
          {
            id: 'general', name: 'Filtros gerais', about: 'Etiquetas, campos criados por você e respostas deste fluxo.', icon: icon(Tag),
            items: [item('tag'), ...contactOptions.fields.map(({ id, name }) => ({ ...item('custom_field', id, name), under: 'Campo do usuário' })), ...answers.map((name) => ({ ...item('var', name, name), under: 'Resposta deste fluxo' }))],
          },
          { id: 'system', name: 'Campos do sistema', about: 'O que todo contato tem.', icon: icon(AtSign), items: Object.entries(SYSTEM_FIELDS).map(([key, name]) => item('system_field', key, name)) },
        ]}
      />
      {conditions.some(({ subject }) => subject.startsWith('ig_')) && <Hint>Se o Instagram não responder na hora, a conversa vai para a equipe.</Hint>}
      <div className="border-border mt-2 flex flex-col gap-4 border-t pt-4">
        <div><h3 className="mb-2 text-sm font-medium">Se for verdade</h3><ExitTarget from={step} slot="true" value={true_next} /></div>
        <div><h3 className="mb-2 text-sm font-medium">Se não for</h3><ExitTarget from={step} slot="false" value={false_next} /></div>
      </div>
    </div>
  );
}

function ConditionFields({ condition, onChange }: { condition: StepCondition; onChange: (patch: Partial<StepCondition>) => void }) {
  const { contactOptions: { tags, pipelines, loading } } = useFlowEditor();
  const { subject, key, operator, value = '' } = condition;
  const answers = useAnswerNames();
  const number = (label: string) => (
    <input type="number" min={0} value={value} aria-label={label} onChange={(e) => onChange({ value: e.target.value })} className={cn(FIELD, 'h-10 w-24')} />
  );
  if (SUBJECT_KIND[subject] === 'yes') {
    const [yes, no] = YES_NO[subject] ?? ['Sim', 'Não'];
    const stages = pipelines.flatMap((pipeline) => pipeline.stages.map(({ id, name }) => ({ id, name: pipelines.length > 1 ? `${pipeline.name}: ${name}` : name })));
    return (
      <div className="flex flex-col gap-2">
        {subject === 'tag' && <Pick label="Etiqueta da condição" value={key} options={tags} onChange={(id) => onChange({ key: id })} placeholder="Escolha a etiqueta" empty={!loading && noTags} />}
        {subject === 'deal_stage' && <Pick label="Etapa do funil" value={key} options={stages} onChange={(id) => onChange({ key: id })} placeholder="Escolha a etapa" />}
        <Choose label="Como comparar" value={operator} options={[['present', yes], ['absent', no]]} onChange={(next) => onChange({ operator: next })} />
        {subject === 'window_open' && <Hint>Sim: a pessoa escreveu nas últimas 24 horas, e o canal ainda aceita mensagens do fluxo.</Hint>}
      </div>
    );
  }
  if (subject === 'last_message') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        há
        <Choose label="Como comparar" className="w-32 flex-none" value={operator} options={[['less', 'menos de'], ['greater', 'mais de']]} onChange={(next) => onChange({ operator: next })} />
        {number('Quanto tempo')}
        <Choose label="Unidade" className="min-w-28" value={key} options={[['minutes', 'minutos'], ['hours', 'horas'], ['days', 'dias']]} onChange={(next) => onChange({ key: next })} />
      </div>
    );
  }
  if (subject === 'ig_followers') {
    return (
      <div className="flex items-center gap-2 text-sm">
        <Choose label="Como comparar" value={operator} options={[['greater', 'mais de'], ['less', 'menos de']]} onChange={(next) => onChange({ operator: next })} />
        {number('Quantos seguidores')}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {/* The answer was renamed or its question deleted. */}
      {subject === 'var' && !answers.includes(key) && <Pick label="Resposta" value="" options={answers.map((name) => ({ id: name, name }))} onChange={(id) => onChange({ key: id })} placeholder="Escolha a resposta" empty="Nenhuma pergunta deste fluxo tem um nome de resposta." />}
      <Choose label="Como comparar" value={operator} options={TEXT_OPERATORS} onChange={(next) => onChange({ operator: next })} />
      {operator !== 'present' && operator !== 'absent' && (
        <input value={value} maxLength={200} placeholder={operator === 'greater' || operator === 'less' ? 'Um número' : 'Escreva o valor'} aria-label="Valor" onChange={(e) => onChange({ value: e.target.value })} className={cn(FIELD, 'h-10')} />
      )}
    </div>
  );
}

// ---- Randomizer ----

/** Shades of the colour of the step, so the bar and the list match. */
const shade = (i: number) => `color-mix(in oklch, ${nodeColors('randomizer').solid} ${100 - i * 14}%, var(--flow-card))`;

export function RandomizerForm({ node }: { node: BuilderNode }) {
  const { updateNodeConfig } = useFlowEditor();
  const step = node.node_key;
  const { paths, every_time } = randomizerOf(node.config);
  const problems = useProblems(step);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
        {paths.map(({ id, percent }, i) => <span key={id} style={{ width: `${percent}%`, background: shade(i) }} className="transition-[width] duration-150" />)}
      </div>
      {paths.map(({ id, percent, next_node_key }, i) => (
        <section key={id} aria-label={`Variação ${pathName(i)}`} className="rounded-lg bg-[var(--flow-block)] p-3">
          <div className="mb-2.5 flex items-center gap-2.5 max-md:flex-wrap">
            <span className="size-3 shrink-0 rounded-full" style={{ background: shade(i) }} aria-hidden />
            <h3 className="text-sm font-medium max-md:flex-1">{pathName(i)}</h3>
            <input
              type="range" min={0} max={100} value={percent} aria-label={`Porcentagem da variação ${pathName(i)}`} className="accent-primary min-w-0 flex-1 max-md:order-last max-md:h-8 max-md:basis-full"
              onChange={(e) => updateNodeConfig(step, { paths: setPercent(paths, id, Number(e.target.value)) })}
            />
            <span className="relative">
              <input
                type="number" min={0} max={100} value={percent} aria-label={`Porcentagem da variação ${pathName(i)}, em número`} className={cn(FIELD, 'h-9 w-[4.5rem] pr-6 tabular-nums')}
                onChange={(e) => updateNodeConfig(step, { paths: setPercent(paths, id, Number(e.target.value)) })}
              />
              <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">%</span>
            </span>
            {paths.length > 2 && (
              <button
                type="button" className={cn(TOOL, '-mr-1')} aria-label={`Excluir a variação ${pathName(i)}`} title="Excluir"
                onClick={() => updateNodeConfig(step, { paths: setPercent(paths, id, 0).filter((path) => path.id !== id) })}
              ><Trash2 /></button>
            )}
          </div>
          <ExitTarget from={step} slot={`path:${id}`} value={next_node_key} />
        </section>
      ))}
      <Problems list={problems('paths')} />
      {paths.length < MAX_PATHS && (
        <button type="button" className={ADD} onClick={() => updateNodeConfig(step, { paths: evenPaths([...paths, { id: newId(), percent: 0, next_node_key: '' }]) })}><Plus className="size-4" /> Nova variação</button>
      )}
      <button type="button" className="text-primary min-h-9 self-start text-sm hover:underline" onClick={() => updateNodeConfig(step, { paths: evenPaths(paths) })}>Dividir por igual</button>
      <Toggle label="Sortear a cada vez" on={every_time} onChange={(next) => updateNodeConfig(step, { every_time: next })} />
      <Hint>{every_time ? 'Quem passar aqui de novo pode cair em outro caminho.' : 'A mesma pessoa cai sempre no mesmo caminho, enquanto as porcentagens não mudarem.'}</Hint>
      <Warnings step={step} />
    </div>
  );
}

// ---- Delay ----

const UNITS: [WaitUnit, string][] = [['seconds', 'segundos'], ['minutes', 'minutos'], ['hours', 'horas'], ['days', 'dias']];
const TIME = cn(FIELD, 'h-10 w-28');
const COMMERCIAL = { from: '09:00', to: '18:00', days: [1, 2, 3, 4, 5] };

export function WaitForm({ node }: { node: BuilderNode }) {
  const { updateNodeConfig, contactOptions } = useFlowEditor();
  const step = node.node_key;
  const cfg = node.config as Partial<WaitNodeConfig>;
  const set = (patch: Partial<WaitNodeConfig>) => updateNodeConfig(step, patch as Record<string, unknown>);
  const problems = useProblems(step);
  const byDate = cfg.mode === 'date';
  const date = cfg.date ?? { source: 'fixed' as const, day: '', time: '09:00', field_id: '' };
  const setDate = (patch: Partial<typeof date>) => set({ date: { ...date, ...patch } });
  const { hours } = cfg;
  return (
    <div className="flex flex-col gap-2">
      <Choice name={`wait-${step}`} checked={!byDate} onSelect={() => set({ mode: 'duration' })} label="Esperar um tempo">
        <div className="flex gap-2">
          <input type="number" min={1} step={1} inputMode="numeric" value={cfg.amount || ''} aria-label="Quanto tempo" onChange={(e) => set({ amount: Math.trunc(Number(e.target.value)) || 0 })} className={cn(FIELD, 'h-10 w-24')} />
          <Choose label="Unidade" value={cfg.unit ?? 'minutes'} options={UNITS} onChange={(unit) => set({ unit })} />
        </div>
        <Problems list={problems('amount')} />
      </Choice>
      <Choice name={`wait-${step}`} checked={byDate} onSelect={() => set({ mode: 'date', date })} label="Esperar até uma data">
        <div className="flex flex-col gap-2">
          <Choose label="Qual data" value={date.source} options={[['fixed', 'Uma data que eu escolho'], ['custom_field', 'Uma data do contato']]} onChange={(source) => setDate({ source })} />
          {date.source === 'custom_field'
            ? <Pick label="Campo com a data" value={date.field_id} options={contactOptions.fields} onChange={(field_id) => setDate({ field_id })} placeholder="Escolha o campo com a data" empty={!contactOptions.loading && 'A empresa ainda não tem campos do usuário.'} />
            : <input type="date" value={date.day} aria-label="Data" onChange={(e) => setDate({ day: e.target.value })} className={cn(FIELD, 'h-10')} />}
          <label className="flex items-center gap-2 text-sm">às <input type="time" value={date.time} aria-label="Horário" onChange={(e) => setDate({ time: e.target.value })} className={TIME} /></label>
          {date.source === 'custom_field' && <Hint>O campo precisa ter a data no formato 31/12/2026. Se tiver também a hora, vale a do campo. Sem data, o fluxo segue sem esperar.</Hint>}
        </div>
        <Problems list={problems('date')} />
      </Choice>
      <Toggle label="Continuar só em certos horários" on={Boolean(hours)} onChange={(on) => set({ hours: on ? COMMERCIAL : null })}>
        {hours && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">das <input type="time" value={hours.from} aria-label="Início" onChange={(e) => set({ hours: { ...hours, from: e.target.value } })} className={TIME} /></label>
              <label className="flex items-center gap-2">às <input type="time" value={hours.to} aria-label="Fim" onChange={(e) => set({ hours: { ...hours, to: e.target.value } })} className={TIME} /></label>
            </div>
            <div className="flex gap-1">
              {WEEKDAYS.map((name, day) => {
                const on = hours.days.includes(day);
                return (
                  <button
                    key={name} type="button" aria-pressed={on} onClick={() => set({ hours: { ...hours, days: on ? hours.days.filter((other) => other !== day) : [...hours.days, day] } })}
                    className={cn('h-9 min-w-0 flex-1 rounded-md border text-xs transition-colors', on ? 'border-primary bg-primary-soft text-primary font-medium' : 'border-input hover:border-primary bg-[var(--flow-card)]')}
                  >{name}</button>
                );
              })}
            </div>
            <Hint>Se a espera acabar fora desse horário, o fluxo continua no começo do próximo. Horário de Brasília.</Hint>
          </>
        )}
        <Problems list={problems('hours')} />
      </Toggle>
      <Warnings step={step} />
      <Next><StepTarget from={step} slot="next" value={cfg.next_node_key ?? ''} /></Next>
    </div>
  );
}

// ---- Another automation ----

export function StartFlowForm({ node }: { node: BuilderNode }) {
  const { flow, contactOptions, updateNodeConfig } = useFlowEditor();
  const id = String(node.config.flow_id ?? '');
  const others = contactOptions.flows.filter((other) => other.id !== flow.id && (other.channel ?? 'whatsapp') === (flow.channel ?? 'whatsapp'));
  const chosen = others.find((other) => other.id === id);
  return (
    <div className="flex flex-col gap-3">
      <Pick
        label="Automação" value={id} placeholder="Escolha a automação" onChange={(flow_id) => updateNodeConfig(node.node_key, { flow_id })}
        options={others.map((other) => ({ id: other.id, name: other.status === 'active' ? other.name : `${other.name} (parada)` }))}
        empty={!contactOptions.loading && 'Você ainda não tem outra automação neste canal.'}
      />
      {chosen && chosen.status !== 'active' && <p className="text-[13px] leading-relaxed text-[var(--flow-warn)]">Esta automação está parada. Enquanto ela não for ativada, quem chegar aqui vai para a equipe.</p>}
      {chosen && <a href={`/flows/${chosen.id}`} target="_blank" rel="noreferrer" className="text-primary flex min-h-9 items-center gap-1.5 self-start text-sm hover:underline"><ExternalLink className="size-4" aria-hidden /> Abrir automação</a>}
      <Hint>Este fluxo termina aqui e o outro começa do início, sem precisar do gatilho dele. As respostas da pessoa vão junto.</Hint>
    </div>
  );
}

// ---- AI ----

export function AiForm({ node }: { node: BuilderNode }) {
  const { flow, updateNodeConfig } = useFlowEditor();
  const step = node.node_key;
  const { goal, context, collect, max_replies, done_next, failed_next } = aiStepOf(node.config);
  const problems = useProblems(step);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(Boolean(goal));
  const set = (patch: Record<string, unknown>) => updateNodeConfig(step, patch);
  const edit = (id: string, patch: Partial<AiCollect>) => set({ collect: collect.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  const generate = async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/flows/ai-step', {
        method: 'POST', headers: { 'content-type': 'application/json', ...companyHeaders(flow.account_id) },
        body: JSON.stringify({ goal, context, channel: flow.channel ?? 'whatsapp' }),
      });
      const data = await response.json().catch(() => null) as { context?: string; error?: string } | null;
      if (!response.ok || !data?.context) throw new Error(data?.error);
      set({ context: data.context });
    } catch (error) {
      toast.error((error instanceof Error && error.message) || 'Não foi possível gerar o contexto. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };
  /** The first name it gets stays, so the texts that use it keep working. */
  const nameIt = ({ id, label, var_key }: AiCollect) => {
    const base = varName(label.trim().toLowerCase()).replace(/^_+|_+$/g, '').slice(0, 30);
    if (var_key || !base) return;
    const used = new Set(collect.map((item) => item.var_key));
    let name = base;
    for (let i = 2; used.has(name); i += 1) name = `${base}_${i}`;
    edit(id, { var_key: name });
  };
  return (
    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor={`goal-${step}`} className="mb-1.5 block text-[13px]">Objetivo</label>
        <textarea
          id={`goal-${step}`} value={goal} rows={2} maxLength={AI_GOAL_MAX} placeholder="Descobrir se a pessoa é dona de escola e quer captar alunos"
          onChange={(e) => set({ goal: e.target.value })} onBlur={() => setTouched(true)} className={cn(FIELD, 'field-sizing-content block resize-none py-2.5 leading-relaxed')}
        />
        {touched && <Problems list={problems('goal')} />}
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor={`context-${step}`} className="text-[13px]">Contexto e instruções</label>
          <button type="button" disabled={!goal.trim() || busy} onClick={() => void generate()} className="text-primary flex min-h-8 items-center gap-1.5 text-[13px] hover:underline disabled:pointer-events-none disabled:opacity-50">
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}{busy ? 'Gerando…' : context.trim() ? 'Gerar de novo' : 'Gerar'}
          </button>
        </div>
        <textarea
          id={`context-${step}`} value={context} rows={4} disabled={busy} placeholder="O que a IA precisa saber e como deve falar"
          onChange={(e) => set({ context: e.target.value })} className={cn(FIELD, 'field-sizing-content block max-h-80 resize-none py-2.5 leading-relaxed')}
        />
        <p className={cn('mt-1 text-right text-xs tabular-nums', context.length > AI_CONTEXT_MAX ? 'text-[var(--flow-no)]' : 'text-muted-foreground')}>{(AI_CONTEXT_MAX - context.length).toLocaleString('pt-BR')}</p>
      </div>
      <div>
        <Label>O que descobrir</Label>
        <div className="flex flex-col gap-2">
          {collect.map((item) => (
            <div key={item.id} className="rounded-lg bg-[var(--flow-block)] p-3">
              <div className="mb-2 flex items-center gap-1.5">
                <input value={item.label} maxLength={120} placeholder="Nome da escola" aria-label="Informação" onChange={(e) => edit(item.id, { label: e.target.value })} onBlur={() => nameIt(item)} className={cn(FIELD, 'h-10')} />
                <button type="button" aria-label="Excluir informação" onClick={() => set({ collect: collect.filter(({ id }) => id !== item.id) })} className="text-muted-foreground hover:text-foreground flex size-9 shrink-0 items-center justify-center"><X className="size-4" /></button>
              </div>
              <FieldPick value={item.save_to} onChange={(save_to) => edit(item.id, { save_to })} none="Não salvar no contato" />
            </div>
          ))}
          {collect.length < MAX_COLLECT && <button type="button" className={ADD} onClick={() => set({ collect: [...collect, { id: newId(), label: '', save_to: null }] })}><Plus className="size-4" /> Informação</button>}
        </div>
        <Problems list={problems('collect')} />
      </div>
      <div>
        <Label>Limite de respostas da IA</Label>
        <Choose label="Limite de respostas da IA" value={String(max_replies)} options={Array.from({ length: MAX_AI_REPLIES }, (_, i) => [String(i + 1), String(i + 1)])} onChange={(value) => set({ max_replies: Number(value) })} />
      </div>
      <Hint>Usa a IA e os documentos da sua empresa, configurados em Agentes de IA. Cada resposta é cobrada na conta do provedor que você ligou lá.</Hint>
      <div className="border-border flex flex-col gap-4 border-t pt-4">
        <div><h3 className="mb-2 text-sm font-medium">Quando conseguir</h3><ExitTarget from={step} slot="done" value={done_next} text="Terminar aqui, ou escolher um passo" /></div>
        <div><h3 className="mb-2 text-sm font-medium">Se não conseguir</h3><ExitTarget from={step} slot="failed" value={failed_next} text="Passar para a equipe, ou escolher um passo" /></div>
      </div>
      <Problems list={problems('done_next', 'failed_next', 'max_replies', 'context')} />
    </div>
  );
}

// ---- Note ----

export function NoteForm({ node }: { node: BuilderNode }) {
  const { updateNodeConfig } = useFlowEditor();
  const note = noteOf(node.config);
  const set = (patch: Partial<NoteConfig>) => updateNodeConfig(node.node_key, patch);
  const group = <T extends string>(label: string, value: T, options: [T, string][], onChange: (value: T) => void) => (
    <div>
      <Label>{label}</Label>
      <div className="flex gap-2">
        {options.map(([id, name]) => (
          <Button key={id} type="button" variant="outline" aria-pressed={id === value} onClick={() => onChange(id)} className={cn('h-10 flex-1 rounded-md bg-[var(--flow-card)]', id === value && 'border-primary bg-primary-soft text-primary')}>{name}</Button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div>
        <textarea
          value={note.text} rows={5} maxLength={NOTE_MAX} aria-label="Comentário" placeholder="Escreva para a equipe" onChange={(e) => set({ text: e.target.value })}
          className={cn(FIELD, 'field-sizing-content block max-h-96 resize-none py-2.5 leading-relaxed')}
        />
        <p className="text-muted-foreground mt-1 text-right text-xs tabular-nums">{NOTE_MAX - note.text.length}</p>
      </div>
      {group('Tamanho do bloco', note.size, (Object.keys(NOTE_SIZE) as NoteConfig['size'][]).map((id) => [id, NOTE_SIZE[id].label]), (size) => set({ size }))}
      {group('Tamanho do texto', note.font, [['normal', 'Normal'], ['large', 'Grande']], (font) => set({ font }))}
      <Hint>Só aparece aqui no quadro. O cliente não vê e o fluxo não passa por ele.</Hint>
    </div>
  );
}
