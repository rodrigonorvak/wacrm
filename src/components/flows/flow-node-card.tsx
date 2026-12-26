'use client';

/**
 * One step on the canvas: a coloured header by kind of step, what the
 * customer receives in the body, and named exits on the right edge.
 */

import { Handle, NodeToolbar, Position, type NodeProps, type Node } from '@xyflow/react';
import { Clock, Copy, ExternalLink, FileText, ImageIcon, MessageCircleQuestion, Mic, Trash2, Video, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { showFields } from '@/lib/flows/answers';
import { outgoingSlots } from '@/lib/flows/edges';
import { actionsOf, stopsFlow } from '@/lib/flows/actions';
import { aiStepOf, noteOf, NOTE_SIZE, pathName, randomizerOf, stepConditions } from '@/lib/flows/logic';
import { ANSWERS, buttonsOf, messageOf, waitsForChoice, type MessageBlock, type MessageButton } from '@/lib/flows/message';
import { ChannelMark } from './channel-icons';
import { clicksText } from './forms/message-buttons';
import { ACTION_ICON } from './forms/actions-form';
import { actionText, conditionText, GONE } from './logic-text';
import { useFlowEditor } from './flow-editor-state';
import { NewTriggerButton, TRIGGERS, TriggerMark, triggerDetail } from './triggers';
import { NODE_META, nodeColors, summarizeNode, type BuilderNode } from './shared';

export interface NodeData extends Record<string, unknown> {
  node: BuilderNode;
  isEntry: boolean;
  isFlashed: boolean;
  /** Exits that already lead somewhere. */
  connected: string[];
  tagName: string | null;
}

export const NODE_WIDTH = 280;

/** Rough height for auto-layout, before the browser measures the card. */
export function estimateNodeHeight(node: BuilderNode): number {
  if (node.node_type === 'end') return 60;
  if (node.node_type === 'handoff') return 110;
  if (node.node_type === 'actions') return 130 + actionsOf(node.config).actions.length * 26;
  if (node.node_type === 'start_flow') return 110;
  if (node.node_type === 'message') {
    const { blocks } = messageOf(node.config);
    return 90 + blocks.reduce((sum, block) => sum + (block.kind === 'delay' ? 40 : 80) + buttonsOf(block).length * 42, 0);
  }
  const rows = node.node_type === 'send_message' ? 1 : outgoingSlots(node).length;
  return 150 + rows * 38;
}

const MESSAGE_TYPES = new Set([
  'message',
  'send_message',
  'send_buttons',
  'send_list',
  'send_media',
  'collect_input',
]);

const MEDIA_ICON = { image: ImageIcon, video: Video, audio: Mic, document: FileText };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function Exit({
  id,
  connected,
  color,
  className,
}: {
  id: string;
  connected: boolean;
  color?: string;
  className?: string;
}) {
  const stroke = color ?? 'var(--flow-line)';
  return (
    <Handle
      type="source"
      id={id}
      position={Position.Right}
      style={{ borderColor: stroke, background: connected ? stroke : 'var(--flow-card)' }}
      className={cn('!right-0 !size-3 !border-2', className)}
    />
  );
}

function ExitRow({
  id,
  label,
  connected,
  color,
}: {
  id: string;
  label: string;
  connected: boolean;
  color?: string;
}) {
  return (
    <div className="text-muted-foreground relative -mx-4 px-4 py-1.5 text-right text-[13px]">
      {label}
      <Exit id={id} connected={connected} color={color} />
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-input text-muted-foreground rounded-xl border-[1.5px] border-dashed px-3 py-4 text-center text-[13px]">
      {children}
    </div>
  );
}

function Bubble({ text, empty }: { text: string; empty: string }) {
  if (!text.trim()) return <Empty>{empty}</Empty>;
  return <p className="line-clamp-5 text-[13px] leading-snug break-words whitespace-pre-line">{text}</p>;
}

/** What each content of a message looks like on the board. */
function Content({ block, on }: { block: MessageBlock; on: (id: string) => boolean }) {
  const { linkClicks } = useFlowEditor();
  const buttons = (list: MessageButton[]) => list.map((button) => {
    const clicks = linkClicks.get(button.id);
    return (
      <div key={button.id} className="bg-[var(--flow-card)] relative mt-1.5 rounded-lg px-3 py-2 text-center text-[13px] font-medium">
        <span className="flex items-center justify-center gap-1.5">
          <span className={cn('truncate', !button.title.trim() && 'text-muted-foreground font-normal')}>{button.title.trim() || 'Botão sem texto'}</span>
          {button.action === 'url' && <ExternalLink className="text-muted-foreground size-3.5 shrink-0" aria-label="Abre um site" />}
        </span>
        {button.action === 'url'
          ? !!clicks && <span className="text-muted-foreground block text-xs font-normal">{clicksText(clicks)}</span>
          : <Exit id={`button:${button.id}`} connected={on(`button:${button.id}`)} className="!-right-7" />}
      </div>
    );
  });
  switch (block.kind) {
    case 'text':
      if (!block.text.trim() && block.buttons.length === 0) return <Empty>Escreva a mensagem</Empty>;
      return (
        <div className="bg-muted rounded-xl px-3 py-2.5">
          <Bubble text={showFields(block.text)} empty="Escreva a mensagem" />
          {buttons(block.buttons)}
        </div>
      );
    case 'question':
      return (
        <div className="bg-muted rounded-xl px-3 py-2.5">
          <Bubble text={showFields(block.text)} empty="Escreva a pergunta" />
          <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-xs">
            <MessageCircleQuestion className="size-3.5 shrink-0" aria-hidden />
            <span className="line-clamp-2">{block.answer === 'choice' ? block.options.map(({ title }) => title.trim()).filter(Boolean).join(', ') || 'Escreva as opções' : `Espera: ${ANSWERS[block.answer]?.label.toLowerCase()}`}</span>
          </p>
          <div className="text-muted-foreground relative -mr-3 mt-1.5 pr-3 text-right text-[13px]">
            Se não responder
            <Exit id={`none:${block.id}`} connected={on(`none:${block.id}`)} color="var(--flow-warn)" className="!-right-4" />
          </div>
        </div>
      );
    case 'delay':
      return <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs"><Clock className="size-3.5" aria-hidden /> {block.seconds} {block.seconds === 1 ? 'segundo' : 'segundos'}</p>;
    case 'card': case 'gallery':
      return (
        <>
          {block.text?.trim() && <div className="bg-muted rounded-xl px-3 py-2.5"><Bubble text={showFields(block.text)} empty="" /></div>}
          {block.cards.map((card) => (
            <div key={card.id} className="bg-muted rounded-xl px-3 py-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {card.image && <img src={card.image} alt="" draggable={false} className="mb-2 aspect-video w-full rounded-lg object-cover" />}
              <p className={cn('truncate text-[13px] font-medium', !card.title.trim() && 'text-muted-foreground')}>{showFields(card.title).trim() || 'Cartão sem título'}</p>
              {card.subtitle.trim() && <p className="text-muted-foreground line-clamp-2 text-xs">{showFields(card.subtitle)}</p>}
              {buttons(card.buttons)}
            </div>
          ))}
        </>
      );
    default: {
      const Icon = MEDIA_ICON[block.kind];
      if (!block.url) return <Empty>Escolha {{ image: 'a imagem', video: 'o vídeo', audio: 'o áudio', document: 'o arquivo' }[block.kind]}</Empty>;
      return (
        <div className="bg-muted overflow-hidden rounded-xl">
          {block.kind === 'image'
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={block.url} alt="" draggable={false} className="max-h-36 w-full object-cover" />
            : <p className="flex items-center gap-2 px-3 py-2.5 text-[13px]"><Icon className="size-4 shrink-0" aria-hidden /><span className="truncate">{block.filename || 'Arquivo'}</span></p>}
          {block.caption?.trim() && <p className="line-clamp-3 px-3 pt-1 pb-2.5 text-[13px]">{showFields(block.caption)}</p>}
        </div>
      );
    }
  }
}

function Body({ data }: { data: NodeData }) {
  const { node, connected, tagName } = data;
  const t = useTranslations('Flows.builder.card');
  const tSummary = useTranslations('Flows.summary');
  const { state, flow, triggerView, openTriggers, contactOptions } = useFlowEditor();
  const cfg = node.config;
  // While the lists load there is no name to show, which is not the same as deleted.
  const nameOf = (id: unknown) => contactOptions.nameOf(id) ?? (contactOptions.loading ? '…' : GONE);
  const slots = outgoingSlots(node);
  const on = (id: string) => connected.includes(id);
  const next = <ExitRow id="next" label={t('next')} connected={on('next')} />;

  switch (node.node_type) {
    case 'start': {
      const active = state.triggers;
      return (
        <>
          {active.length === 0 && (
            <p className="text-muted-foreground pb-1 text-[13px] leading-snug">
              O gatilho é o que faz a automação começar. Clique para adicionar.
            </p>
          )}
          {active.map((trigger) => (
            <button
              key={trigger.id}
              type="button"
              onClick={() => openTriggers(trigger.id)}
              className={cn(
                'nodrag bg-[var(--flow-block)] hover:ring-primary flex w-full gap-2.5 rounded-lg px-3 py-2.5 text-left transition-shadow hover:ring-1',
                triggerView === trigger.id && 'ring-primary ring-1'
              )}
            >
              <TriggerMark type={trigger.type} channel={flow.channel} className="mt-px size-4" />
              <span className="min-w-0">
                <span className="block text-[13px] leading-snug">{trigger.name ?? TRIGGERS[trigger.type].when}</span>
                <span className="text-muted-foreground mt-1 line-clamp-2 block text-xs">{triggerDetail(trigger.type, trigger.config, contactOptions.nameOf)}</span>
              </span>
            </button>
          ))}
          <NewTriggerButton onClick={() => openTriggers('pick')} />
          <ExitRow id="next" label={t('then')} connected={on('next')} />
        </>
      );
    }
    case 'message': {
      const config = messageOf(cfg);
      return (
        <>
          {config.blocks.length === 0 && <Empty>Adicione um conteúdo</Empty>}
          {config.blocks.map((block) => <Content key={block.id} block={block} on={on} />)}
          {config.quick_replies.map((reply) => (
            <div key={reply.id} className="relative -mr-4 flex justify-end pr-4">
              <span className={cn('border-input max-w-full truncate rounded-full border px-3 py-1 text-[13px]', !reply.title.trim() && 'text-muted-foreground')}>{reply.title.trim() || 'Resposta sem texto'}</span>
              <Exit id={`button:${reply.id}`} connected={on(`button:${reply.id}`)} />
            </div>
          ))}
          {!waitsForChoice(config) && next}
        </>
      );
    }
    case 'send_message':
      return (
        <>
          <div className={cn(str(cfg.text) && 'bg-muted rounded-xl px-3 py-2.5')}>
            <Bubble text={str(cfg.text)} empty={t('emptyText')} />
          </div>
          {next}
        </>
      );
    case 'collect_input':
      return (
        <>
          <div className={cn(str(cfg.prompt_text) && 'bg-muted rounded-xl px-3 py-2.5')}>
            <Bubble text={str(cfg.prompt_text)} empty={t('emptyQuestion')} />
          </div>
          <p className="bg-primary-soft text-primary rounded-xl px-3 py-2 text-[13px]">{t('waitingReply')}</p>
          <ExitRow id="next" label={t('afterReply')} connected={on('next')} />
        </>
      );
    case 'send_buttons':
    case 'send_list':
      return (
        <div className="bg-muted rounded-xl px-3 py-2.5">
          <Bubble text={str(cfg.text)} empty={t('emptyText')} />
          <div className="mt-2 flex flex-col gap-1.5">
            {slots.map((slot) => (
              <div
                key={slot.id}
                className="bg-[var(--flow-card)] relative rounded-lg px-3 py-2 text-center text-[13px] font-medium"
              >
                <span className="block truncate">{slot.label || t('emptyButton')}</span>
                {/* 28px: the paddings between this row and the card's edge. */}
                <Exit id={slot.id} connected={on(slot.id)} className="!-right-7" />
              </div>
            ))}
          </div>
        </div>
      );
    case 'send_media': {
      const kind = str(cfg.media_type) as keyof typeof MEDIA_ICON;
      const url = str(cfg.media_url);
      const Icon = MEDIA_ICON[kind] ?? FileText;
      return (
        <>
          {!url ? (
            <Empty>{t('emptyFile')}</Empty>
          ) : (
            <div className="bg-muted overflow-hidden rounded-xl">
              {kind === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" draggable={false} className="max-h-36 w-full object-cover" />
              ) : (
                <p className="flex items-center gap-2 px-3 py-2.5 text-[13px]">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{str(cfg.filename) || tSummary(kind || 'media')}</span>
                </p>
              )}
              {str(cfg.caption) && <p className="line-clamp-3 px-3 pt-1 pb-2.5 text-[13px]">{str(cfg.caption)}</p>}
            </div>
          )}
          {next}
        </>
      );
    }
    case 'condition': {
      const { match, conditions } = stepConditions(cfg);
      return (
        <>
          {conditions.length > 1 && <p className="text-muted-foreground text-xs">{match === 'any' ? 'Basta uma ser verdade' : 'Todas precisam ser verdade'}</p>}
          {conditions.length === 0 && <Empty>{t('emptyCondition')}</Empty>}
          {conditions.map((condition, i) => (
            <p key={i} className="rounded-lg bg-[var(--flow-block)] px-3 py-2 text-[13px] leading-snug break-words">{conditionText(condition, nameOf)}</p>
          ))}
          <div>
            <ExitRow id="true" label={t('yes')} connected={on('true')} color="var(--flow-yes)" />
            <ExitRow id="false" label={t('no')} connected={on('false')} color="var(--flow-no)" />
          </div>
        </>
      );
    }
    case 'actions': {
      const config = actionsOf(cfg);
      return (
        <>
          {config.actions.length === 0 && <Empty>Escolha uma ação</Empty>}
          {config.actions.map((action) => {
            const Icon = ACTION_ICON[action.kind];
            return (
              <p key={action.id} className="flex gap-2 text-[13px] leading-snug">
                {Icon && <Icon className="text-muted-foreground mt-px size-4 shrink-0" aria-hidden />}
                <span className="line-clamp-2 min-w-0 break-words">{actionText(action, nameOf)}</span>
              </p>
            );
          })}
          {!stopsFlow(config) && next}
        </>
      );
    }
    case 'randomizer': {
      const { paths, every_time } = randomizerOf(cfg);
      return (
        <>
          {paths.map(({ id, percent }, i) => (
            <div key={id} className="relative -mr-4 pr-4">
              <div className="relative flex justify-between overflow-hidden rounded-lg bg-[var(--flow-block)] px-3 py-2 text-[13px]">
                <span className="absolute inset-y-0 left-0" style={{ width: `${percent}%`, background: nodeColors('randomizer').soft }} aria-hidden />
                <span className="relative font-medium">{pathName(i)}</span>
                <span className="relative tabular-nums">{percent}%</span>
              </div>
              <Exit id={`path:${id}`} connected={on(`path:${id}`)} />
            </div>
          ))}
          {every_time && <p className="text-muted-foreground text-xs">Sorteia a cada vez</p>}
        </>
      );
    }
    case 'start_flow': {
      const id = str(cfg.flow_id);
      const name = nameOf(id);
      return id ? <p className="text-[13px] font-medium break-words">{name}</p> : <Empty>Escolha a automação</Empty>;
    }
    case 'ai': {
      const { goal, collect } = aiStepOf(cfg);
      const wanted = collect.map(({ label }) => label.trim()).filter(Boolean).join(', ');
      return (
        <>
          {goal.trim() ? <p className="line-clamp-4 text-[13px] leading-snug break-words">{goal}</p> : <Empty>Escreva o objetivo</Empty>}
          {wanted && <p className="text-muted-foreground line-clamp-2 text-xs">Descobre: {wanted}</p>}
          <div>
            <ExitRow id="done" label="Conseguiu" connected={on('done')} color="var(--flow-yes)" />
            <ExitRow id="failed" label="Não conseguiu" connected={on('failed')} color="var(--flow-no)" />
          </div>
        </>
      );
    }
    case 'set_tag':
      return (
        <>
          {str(cfg.tag_id) ? (
            <p className="text-[13px]">
              {t(cfg.mode === 'remove' ? 'removeTag' : 'addTag')}{' '}
              {tagName && <strong className="font-semibold">{tagName}</strong>}
            </p>
          ) : (
            <Empty>{t('emptyTag')}</Empty>
          )}
          {next}
        </>
      );
    case 'wait': {
      const time = summarizeNode(node, tSummary);
      return (
        <>
          {time ? (
            <p className="text-[13px]">
              {t.rich('waitText', { time, b: (c) => <strong className="font-semibold">{c}</strong> })}
            </p>
          ) : (
            <Empty>{t('emptyWait')}</Empty>
          )}
          {next}
        </>
      );
    }
    case 'handoff':
      return <p className="line-clamp-3 text-[13px] leading-snug">{str(cfg.note) || t('handoffText')}</p>;
    default:
      return null;
  }
}

/** A note for the team, apart from the flow: nothing connects to it. */
export function NoteCard({ data, selected }: NodeProps<Node<NodeData>>) {
  const { removeNode, duplicateNode } = useFlowEditor();
  const { text, size, font } = noteOf(data.node.config);
  const { width, height } = NOTE_SIZE[size];
  const TOOL = 'flex size-9 items-center justify-center rounded-lg';
  return (
    <div
      style={{ width, minHeight: height, background: nodeColors('note').soft }}
      className={cn('text-foreground rounded-xl px-4 py-3.5 text-left transition-shadow', selected && 'ring-primary ring-2', data.isFlashed && 'ring-2 ring-amber-500')}
    >
      <NodeToolbar isVisible={selected} position={Position.Top} align="end" offset={8}>
        <div className="flex rounded-xl bg-[var(--flow-card)] p-1 shadow-[0_4px_16px_rgb(15_23_42_/_16%)]">
          <button type="button" onClick={() => duplicateNode(data.node.node_key)} aria-label="Duplicar" title="Duplicar" className={cn(TOOL, 'hover:bg-muted')}><Copy className="size-[18px]" /></button>
          <button type="button" onClick={() => removeNode(data.node.node_key)} aria-label="Excluir" title="Excluir" className={cn(TOOL, 'hover:bg-destructive/10 text-[var(--flow-no)]')}><Trash2 className="size-[18px]" /></button>
        </div>
      </NodeToolbar>
      <p className={cn('break-words whitespace-pre-line', font === 'large' ? 'text-xl leading-snug font-medium' : 'text-sm leading-relaxed', !text.trim() && 'text-muted-foreground')}>{text.trim() ? text : 'Escreva um comentário'}</p>
    </div>
  );
}

export function FlowNodeCard({ data, selected }: NodeProps<Node<NodeData>>) {
  const t = useTranslations('Flows.builder');
  const { duplicateNode, removeNode, flow } = useFlowEditor();
  const instagram = flow.channel === 'instagram';
  const { node, isFlashed } = data;
  const type = node.node_type;
  const isStart = type === 'start';
  const isMessage = MESSAGE_TYPES.has(type);
  const Icon = isStart ? Zap : NODE_META[type].icon;
  const c = nodeColors(type);

  return (
    <div
      style={{ width: NODE_WIDTH }}
      className={cn(
        'bg-[var(--flow-card)] text-foreground relative rounded-2xl text-left shadow-[0_2px_10px_rgb(15_23_42_/_9%)] transition-shadow',
        selected ? 'ring-primary ring-2' : 'hover:shadow-[0_6px_20px_rgb(15_23_42_/_14%)]',
        isFlashed && 'ring-2 ring-amber-500'
      )}
    >
      {!isStart && (
        <NodeToolbar isVisible={selected} position={Position.Top} align="end" offset={8}>
          <div className="bg-[var(--flow-card)] flex rounded-xl p-1 shadow-[0_4px_16px_rgb(15_23_42_/_16%)]">
            <button
              type="button"
              onClick={() => duplicateNode(node.node_key)}
              aria-label={t('duplicateNode')}
              title={t('duplicateNode')}
              className="hover:bg-muted text-foreground flex size-9 items-center justify-center rounded-lg"
            >
              <Copy className="size-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => removeNode(node.node_key)}
              aria-label={t('deleteNode')}
              title={t('deleteNode')}
              className="hover:bg-destructive/10 text-[var(--flow-no)] flex size-9 items-center justify-center rounded-lg"
            >
              <Trash2 className="size-[18px]" />
            </button>
          </div>
        </NodeToolbar>
      )}
      {!isStart && (
        <Handle
          type="target"
          position={Position.Left}
          style={{ background: 'var(--flow-line)' }}
          className="!top-[22px] !size-2.5 !border-0"
        />
      )}

      <div
        className={cn('flex items-center gap-2.5 rounded-t-2xl px-4 py-2.5', type === 'end' && 'rounded-b-2xl')}
        style={isStart || isMessage ? undefined : { background: c.soft }}
      >
        {isMessage ? (
          <ChannelMark channel={flow.channel} className="size-8" />
        ) : (
          <Icon
            className="size-[18px] shrink-0"
            style={{ color: isStart ? 'var(--foreground)' : c.solid }}
            strokeWidth={isStart ? 1.7 : 2}
            aria-hidden
          />
        )}
        <div className="min-w-0 leading-tight">
          {isMessage && <span className="text-muted-foreground block text-xs">{instagram ? 'Instagram' : 'WhatsApp'}</span>}
          <span className={cn('block truncate text-sm', !isStart && 'font-semibold')}>
            {isStart ? t('whenLabel') : t(`nodes.${type}.label`)}
          </span>
        </div>
      </div>
      {type !== 'end' && (
        <div className={cn('flex flex-col gap-2 px-4 pb-3.5', isMessage || isStart ? 'pt-1' : 'pt-3')}>
          <Body data={data} />
        </div>
      )}
    </div>
  );
}
