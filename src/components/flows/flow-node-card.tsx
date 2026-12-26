'use client';

/**
 * One step on the canvas: a coloured header by kind of step, what the
 * customer receives in the body, and named exits on the right edge.
 */

import { Handle, NodeToolbar, Position, type NodeProps, type Node } from '@xyflow/react';
import { Copy, FileText, ImageIcon, Mic, Trash2, Video, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { outgoingSlots } from '@/lib/flows/edges';
import { ChannelMark } from './channel-icons';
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
  const rows = node.node_type === 'send_message' ? 1 : outgoingSlots(node).length;
  return 150 + rows * 38;
}

const MESSAGE_TYPES = new Set([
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

function Body({ data }: { data: NodeData }) {
  const { node, connected, tagName } = data;
  const t = useTranslations('Flows.builder.card');
  const tSummary = useTranslations('Flows.summary');
  const { state, flow, triggerView, openTriggers, contactOptions } = useFlowEditor();
  const cfg = node.config;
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
    case 'condition':
      return (
        <>
          {summarizeNode(node, tSummary) ? (
            <p className="text-[13px] leading-snug">{summarizeNode(node, tSummary)}</p>
          ) : (
            <Empty>{t('emptyCondition')}</Empty>
          )}
          <div>
            <ExitRow id="true" label={t('yes')} connected={on('true')} color="var(--flow-yes)" />
            <ExitRow id="false" label={t('no')} connected={on('false')} color="var(--flow-no)" />
          </div>
        </>
      );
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
