'use client';

/** The actions step: a list of things done in order, chosen in a window. */

import { useState } from 'react';
import {
  ArrowDown, ArrowUp, Bell, BotOff, ChartNoAxesCombined, CircleCheck, Eraser, Globe, Inbox, Kanban, MessageSquareText, MoveRight, Plus, SquarePen, Tag, TagX, Trash2, UserPlus, UserRound, UserRoundCheck, X, type LucideIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  ACTIONS, ACTION_GROUPS, MAX_ACTIONS, MAX_WEBHOOK_SAVES, META_EVENTS, NOTICE_MAX, PAUSES, actionsOf, newAction, stopsFlow,
  type ActionKind, type FieldRef, type FlowAction,
} from '@/lib/flows/actions';
import { SYSTEM_FIELDS } from '@/lib/flows/contact-trigger';
import { FIELD } from '../comment-setup';
import { noTags, Pick } from '../contact-forms';
import { useFlowEditor } from '../flow-editor-state';
import { PickerIcon, PickerWindow } from '../picker-window';
import { nodeColors, type BuilderNode } from '../shared';
import { ADD } from './message-buttons';
import { MessageText } from './message-text';
import { Choose, Label, Problems, TOOL } from './parts';
import { StepTarget } from './step-target';

export const ACTION_ICON: Record<ActionKind, LucideIcon> = {
  add_tag: Tag, remove_tag: TagX, set_field: SquarePen, clear_field: Eraser, webhook: Globe, pause_bot: BotOff,
  open_conversation: MessageSquareText, close_conversation: CircleCheck, assign_conversation: UserPlus, notify: Bell,
  create_deal: Kanban, move_deal: MoveRight, assign_seller: UserRoundCheck, meta_event: ChartNoAxesCombined,
};
const GROUP_ICON: Record<string, LucideIcon> = { contact: UserRound, deal: Kanban, inbox: Inbox, automation: BotOff, ads: ChartNoAxesCombined };

export function ActionsForm({ node }: { node: BuilderNode }) {
  const { issues, updateNodeConfig, contactOptions } = useFlowEditor();
  const step = node.node_key;
  const config = actionsOf(node.config);
  const { actions } = config;
  const [picking, setPicking] = useState(false);
  // Just added: what is missing shows once the person moves on.
  const [fresh, setFresh] = useState<string | null>(null);
  const set = (next: FlowAction[]) => updateNodeConfig(step, { actions: next, ...(stopsFlow({ ...config, actions: next }) ? { next_node_key: '' } : {}) });
  const move = (from: number, to: number) => {
    const next = [...actions];
    next.splice(to, 0, ...next.splice(from, 1));
    set(next);
  };
  const mine = issues.filter((issue) => issue.node_key === step && issue.severity === 'error');
  const color = nodeColors('actions').solid;
  const meta = contactOptions.pipelines.some((pipeline) => pipeline.meta);
  return (
    <div className="flex flex-col gap-3">
      {actions.length === 0 && <p className="text-muted-foreground text-[13px] leading-relaxed">O que o CRM faz sozinho quando a pessoa chega aqui. As ações acontecem na ordem da lista.</p>}
      {actions.map((action, i) => {
        const Icon = ACTION_ICON[action.kind] ?? Tag;
        const { label } = ACTIONS[action.kind] ?? { label: 'Ação' };
        return (
          <section
            key={action.id} aria-label={label} className="flow-in rounded-lg bg-[var(--flow-block)] p-3 pt-1.5"
            onBlur={(e) => { if (fresh === action.id && !e.currentTarget.contains(e.relatedTarget)) setFresh(null); }}
          >
            <header className="mb-1 flex items-center">
              <Icon className="text-muted-foreground mr-2 size-4" aria-hidden />
              <h3 className="flex-1 text-[13px] font-medium">{label}</h3>
              <button type="button" className={TOOL} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Subir" title="Subir"><ArrowUp /></button>
              <button type="button" className={TOOL} disabled={i === actions.length - 1} onClick={() => move(i, i + 1)} aria-label="Descer" title="Descer"><ArrowDown /></button>
              <button type="button" className={TOOL} onClick={() => set(actions.filter(({ id }) => id !== action.id))} aria-label="Excluir" title="Excluir"><Trash2 /></button>
            </header>
            <ActionFields action={action} onChange={(patch) => set(actions.map((item) => (item.id === action.id ? { ...item, ...patch } as FlowAction : item)))} />
            {fresh !== action.id && <Problems list={mine.filter(({ field }) => field === `actions.${i}`)} />}
          </section>
        );
      })}
      {actions.length < MAX_ACTIONS && <button type="button" className={ADD} onClick={() => setPicking(true)}><Plus className="size-4" /> Adicionar ação</button>}
      <PickerWindow
        open={picking} onOpenChange={setPicking} title="Escolha uma ação" search="Buscar ação"
        onPick={(kind) => {
          const action = newAction(kind as ActionKind);
          // The one that ends the flow stays at the end.
          const at = actions.at(-1)?.kind === 'pause_bot' ? actions.length - 1 : actions.length;
          set([...actions.slice(0, at), action, ...actions.slice(at)]);
          setFresh(action.id);
          setPicking(false);
        }}
        categories={ACTION_GROUPS.filter(({ id }) => id !== 'ads' || meta).map(({ id, name, about, kinds }) => {
          const Icon = GROUP_ICON[id];
          return {
            id, name, about, icon: <Icon className="size-5 p-px" strokeWidth={1.8} aria-hidden />,
            items: kinds.filter((kind) => kind !== 'pause_bot' || !stopsFlow(config))
              .map((kind) => ({ id: kind, title: ACTIONS[kind].label, under: ACTIONS[kind].about, icon: <PickerIcon icon={ACTION_ICON[kind]} color={color} /> })),
          };
        })}
      />
      <Problems list={mine.filter(({ field }) => field === 'next_node_key' || (field === 'actions' && actions.length > 0))} />
      <div className="border-border mt-2 border-t pt-4">
        <h3 className="mb-2 text-sm font-medium">Próximo passo</h3>
        {stopsFlow(config)
          ? <p className="text-muted-foreground text-[13px] leading-relaxed">Pausar automações encerra este fluxo, então nada vem depois.</p>
          : <StepTarget from={step} slot="next" value={config.next_node_key} />}
      </div>
    </div>
  );
}

/** The fields of the contact that a flow can write. */
export function FieldPick({ value, onChange, without, none }: {
  value: FieldRef | null; onChange: (field: FieldRef | null) => void; without?: string; none?: string;
}) {
  const { flow, contactOptions } = useFlowEditor();
  return (
    <Pick
      label="Campo do contato" value={value?.key ? `${value.type}:${value.key}` : none ? 'none' : ''} placeholder="Escolha o campo"
      options={[
        ...(none ? [{ id: 'none', name: none }] : []),
        // On WhatsApp the phone is the address of the conversation itself.
        ...Object.entries(SYSTEM_FIELDS).filter(([key]) => key !== without && (key !== 'phone' || flow.channel === 'instagram')).map(([key, name]) => ({ id: `system:${key}`, name })),
        ...contactOptions.fields.map(({ id, name }) => ({ id: `custom:${id}`, name })),
      ]}
      onChange={(id) => {
        const [type, key] = id.split(':');
        onChange(key ? { type, key } as FieldRef : null);
      }}
    />
  );
}

const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-muted-foreground mt-2 text-xs leading-relaxed">{children}</p>;

function ActionFields({ action, onChange }: { action: FlowAction; onChange: (patch: Partial<FlowAction>) => void }) {
  const { contactOptions: { tags, members, pipelines, loading } } = useFlowEditor();
  switch (action.kind) {
    case 'add_tag': case 'remove_tag':
      return <Pick label="Etiqueta" value={action.tag_id} options={tags} onChange={(tag_id) => onChange({ tag_id })} placeholder="Escolha a etiqueta" empty={!loading && noTags} />;
    case 'set_field':
      return (
        <div className="flex flex-col gap-2">
          <FieldPick value={action.field} onChange={(field) => onChange({ field })} />
          <MessageText single label="Valor" value={action.value} onChange={(value) => onChange({ value })} max={500} placeholder="Escreva o valor" />
        </div>
      );
    case 'clear_field':
      return <FieldPick value={action.field} onChange={(field) => onChange({ field })} without="name" />;
    case 'open_conversation':
      return <Hint>Se a conversa estava fechada, ela volta para a caixa de entrada.</Hint>;
    case 'close_conversation':
      return <Hint>Se a pessoa escrever de novo, a conversa reabre.</Hint>;
    case 'assign_conversation':
      return (
        <>
          <Pick label="Pessoa da equipe" value={action.user_id} options={members} onChange={(user_id) => onChange({ user_id })} placeholder="Escolha a pessoa" />
          <Hint>O fluxo continua respondendo. Para a pessoa assumir na hora, termine com Encaminhar para atendente.</Hint>
        </>
      );
    case 'notify':
      return (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[...members, ...action.user_ids.filter((id) => !loading && !members.some((member) => member.id === id)).map((id) => ({ id, name: 'Pessoa removida' }))].map(({ id, name }) => {
              const on = action.user_ids.includes(id);
              return (
                <button
                  key={id} type="button" aria-pressed={on} onClick={() => onChange({ user_ids: on ? action.user_ids.filter((other) => other !== id) : [...action.user_ids, id] })}
                  className={cn('h-9 max-w-full truncate rounded-md border px-3 text-[13px] transition-colors', on ? 'border-primary bg-primary-soft' : 'border-input hover:border-primary bg-[var(--flow-card)]')}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <MessageText label="Aviso" value={action.text} onChange={(text) => onChange({ text })} max={NOTICE_MAX} rows={2} placeholder="Escreva o aviso" />
        </div>
      );
    case 'create_deal': case 'move_deal': {
      const pipeline = pipelines.find(({ id }) => id === action.pipeline_id);
      const stages = pipeline?.stages.filter(({ manual }) => !manual) ?? [];
      return (
        <div className="flex flex-col gap-2">
          <Pick label="Funil" value={action.pipeline_id} options={pipelines} onChange={(pipeline_id) => onChange({ pipeline_id, stage_id: '' })} placeholder="Escolha o funil" empty={!loading && 'A empresa ainda não tem funil.'} />
          {pipeline && <Pick label="Etapa" value={action.stage_id} options={stages} onChange={(stage_id) => onChange({ stage_id })} placeholder="Escolha a etapa" />}
          <Hint>
            {action.kind === 'create_deal' ? 'Se o contato já tem um negócio aberto neste funil, nada muda.' : 'Vale para o negócio aberto do contato neste funil. Sem negócio, o fluxo segue.'}
            {pipeline?.stages.some(({ manual }) => manual) && ' Etapas de venda e de agendamento não aparecem: elas pedem um valor ou uma data.'}
          </Hint>
        </div>
      );
    }
    case 'assign_seller':
      return (
        <>
          <Pick label="Vendedor" value={action.profile_id} options={members.map(({ profile, name }) => ({ id: profile, name }))} onChange={(profile_id) => onChange({ profile_id })} placeholder="Escolha o vendedor" />
          <Hint>Vale para o negócio aberto mais recente do contato.</Hint>
        </>
      );
    case 'meta_event':
      return (
        <div className="flex flex-col gap-2">
          <Choose label="Evento" value={action.event} options={Object.entries(META_EVENTS) as [typeof action.event, string][]} onChange={(event) => onChange({ event })} />
          <Pick label="Funil ligado à Meta" value={action.pipeline_id} options={pipelines.filter(({ meta }) => meta)} onChange={(pipeline_id) => onChange({ pipeline_id })} placeholder="Escolha o funil" />
          <Hint>Só é enviado para quem tem um negócio aberto neste funil, uma vez por negócio.</Hint>
        </div>
      );
    case 'pause_bot':
      return (
        <>
          <Choose label="Por quanto tempo" value={String(action.minutes)} options={PAUSES.map(([minutes, name]) => [String(minutes), name])} onChange={(minutes) => onChange({ minutes: Number(minutes) })} />
          <Hint>Encerra este fluxo. Fluxos, automações e a IA ficam em silêncio nesta conversa.</Hint>
        </>
      );
    case 'webhook':
      return (
        <div className="flex flex-col gap-2">
          <input
            type="url" inputMode="url" value={action.url} placeholder="https://" aria-label="Endereço do outro sistema" className={cn(FIELD, 'h-10')}
            onChange={(e) => onChange({ url: e.target.value })}
          />
          <Hint>Envia por POST, em JSON, o contato, os campos e as respostas deste fluxo. Espera até 10 segundos.</Hint>
          {action.save.length > 0 && <Label>Guardar da resposta</Label>}
          {action.save.map(({ path, var_key }, i) => {
            const edit = (patch: Partial<{ path: string; var_key: string }>) => onChange({ save: action.save.map((item, j) => (j === i ? { ...item, ...patch } : item)) });
            return (
              <div key={i} className="flex items-center gap-1.5">
                <input value={path} placeholder="pedido.status" aria-label="Onde está na resposta" onChange={(e) => edit({ path: e.target.value })} className={cn(FIELD, 'h-10')} />
                <input value={var_key} placeholder="nome" aria-label="Nome para usar no fluxo" onChange={(e) => edit({ var_key: varName(e.target.value) })} className={cn(FIELD, 'h-10')} />
                <button type="button" aria-label="Não guardar" onClick={() => onChange({ save: action.save.filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-foreground flex size-9 shrink-0 items-center justify-center"><X className="size-4" /></button>
              </div>
            );
          })}
          {action.save.length < MAX_WEBHOOK_SAVES && <button type="button" className={ADD} onClick={() => onChange({ save: [...action.save, { path: '', var_key: '' }] })}><Plus className="size-4" /> Guardar da resposta</button>}
        </div>
      );
  }
}

/** Accents and spaces out: it goes inside {{vars.…}}. */
export const varName = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^\d+/, '');
