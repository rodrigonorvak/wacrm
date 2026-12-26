'use client';

/** Placeholder beside an unconnected "Quando…": picking an option creates and connects the step. */

import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { useTranslations } from 'next-intl';

import { ChannelMark } from './channel-icons';
import { useFlowEditor } from './flow-editor-state';
import { NODE_META, channelNodeTypes, groupNodeTypesByCategory, nodeColors, type NodeType } from './shared';

export const FIRST_STEP = '__primeiro_passo';
export const FIRST_STEP_HEIGHT = 500;
const OPTIONS: NodeType[] = ['message', 'send_list', 'start_flow', 'ai', 'actions', 'condition', 'randomizer', 'wait', 'handoff'];

export type FirstStepData = { onPick: (type: NodeType) => void } & Record<string, unknown>;

export function FirstStepCard({ data }: NodeProps<Node<FirstStepData>>) {
  const t = useTranslations('Flows.builder');
  const { flow } = useFlowEditor();
  return (
    <div className="border-[var(--flow-line)]/60 w-[280px] cursor-default rounded-2xl border-[1.5px] border-dashed px-4 pt-4 pb-3">
      <Handle type="target" position={Position.Left} isConnectable={false} style={{ background: 'var(--flow-line)' }} className="!top-7 !size-2 !border-0" />
      <p className="text-[15px] font-medium">Escolha o primeiro passo</p>
      {groupNodeTypesByCategory(channelNodeTypes(OPTIONS, flow.channel)).map((group) => (
        <div key={group.id} className="mt-3.5">
          <p className="text-muted-foreground mb-1 text-xs">{t(`categories.${group.id}`)}</p>
          {group.types.map((type) => {
            const Icon = NODE_META[type].icon;
            return (
              <button
                key={type} type="button" onClick={() => data.onPick(type)}
                className="nodrag -mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[var(--flow-card)]"
              >
                {type === 'message' || type === 'send_list' ? <ChannelMark channel={flow.channel} className="size-7" /> : (
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--flow-card)]">
                    <Icon className="size-4" style={{ color: nodeColors(type).solid }} aria-hidden />
                  </span>
                )}
                {t(`nodes.${type}.label`)}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
