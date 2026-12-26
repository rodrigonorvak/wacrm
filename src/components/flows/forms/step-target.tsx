'use client';

/** Where an exit leads: a step created right here, or one that already exists. */

import { useState } from 'react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { applyEdgeConnection } from '@/lib/flows/edges';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChannelMark } from '../channel-icons';
import { useFlowEditor } from '../flow-editor-state';
import { useNodeTitle } from '../node-text';
import { NODE_META, channelNodeTypes, nodeColors, type NodeType } from '../shared';

const NEW: NodeType[] = ['message', 'start_flow', 'ai', 'actions', 'condition', 'randomizer', 'wait', 'handoff', 'end'];
const ROW = 'hover:bg-[var(--flow-block)] flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors';

function StepIcon({ type }: { type: NodeType }) {
  const { flow } = useFlowEditor();
  const Icon = NODE_META[type].icon;
  return type === 'message'
    ? <ChannelMark channel={flow.channel} className="size-5" />
    : <Icon className="size-5 shrink-0" style={{ color: nodeColors(type).solid }} aria-hidden />;
}

export function StepTarget({ from, slot, value, children, className }: {
  /** The step the exit belongs to, and the id of the exit. */
  from: string;
  slot: string;
  value: string;
  /** Other things this exit can do, above the steps. */
  children?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('Flows.builder');
  const title = useNodeTitle();
  const { state, flow, addNode, updateNodeConfig, updateNodePosition } = useFlowEditor();
  const source = state.nodes.find((node) => node.node_key === from);
  const target = state.nodes.find((node) => node.node_key === value);
  if (!source) return null;

  const connect = (key: string) => {
    const patch = applyEdgeConnection(source, slot, key);
    if (patch) updateNodeConfig(from, patch);
  };
  const create = (type: NodeType) => {
    const key = addNode(type);
    connect(key);
    // Beside this one, under whatever is already in that column.
    const x = (source.position_x ?? 0) + 390;
    const column = state.nodes.filter((node) => Math.abs((node.position_x ?? 0) - x) < 280);
    updateNodePosition(key, x, column.reduce((y, node) => Math.max(y, (node.position_y ?? 0) + 260), source.position_y ?? 0));
  };

  if (target) {
    return (
      <div className={cn('border-input flex min-h-11 items-center gap-2.5 rounded-md border bg-[var(--flow-card)] py-1.5 pr-1 pl-3 text-sm', className)}>
        <StepIcon type={target.node_type} />
        <span className="min-w-0 flex-1 truncate">{title(target)}</span>
        <button type="button" onClick={() => connect('')} aria-label="Escolher outro destino" title="Escolher outro destino" className="text-muted-foreground hover:text-foreground flex size-9 shrink-0 items-center justify-center rounded-md">
          <X className="size-4" />
        </button>
      </div>
    );
  }
  const others = state.nodes.filter((node) => node.node_type !== 'start' && node.node_type !== 'note' && node.node_key !== from);
  return (
    <div className={className}>
      {children}
      {channelNodeTypes(NEW, flow.channel).map((type) => (
        <button key={type} type="button" className={ROW} onClick={() => create(type)}>
          <StepIcon type={type} />
          {t(`nodes.${type}.label`)}
        </button>
      ))}
      {others.length > 0 && (
        <Select value="" onValueChange={(key) => key && connect(key as string)}>
          <SelectTrigger size="sm" aria-label="Escolher um passo que já existe" className="border-input data-[size=sm]:h-10 data-[size=sm]:rounded-md mt-1.5 w-full bg-[var(--flow-card)]">
            <SelectValue>{() => <span className="text-muted-foreground">Escolher um passo que já existe</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {others.map((node) => <SelectItem key={node.node_key} value={node.node_key}>{title(node)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

export const TARGET_ROW = ROW;

/** The same, closed while nothing was chosen: for steps with several exits. */
export function ExitTarget({ text = 'Escolher o que acontece', ...props }: { from: string; slot: string; value: string; text?: string }) {
  const { state } = useFlowEditor();
  const [open, setOpen] = useState(false);
  if (open || state.nodes.some((node) => node.node_key === props.value)) return <StepTarget {...props} />;
  return (
    <button type="button" onClick={() => setOpen(true)} className="border-input text-primary hover:border-primary flex min-h-10 w-full items-center justify-center rounded-md border border-dashed bg-[var(--flow-card)] px-3 text-sm transition-colors">
      {text}
    </button>
  );
}
