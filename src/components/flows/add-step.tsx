'use client';

/** The round "+" of the board and the panel of steps it opens. */

import { useState } from 'react';
import { Plus, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import type { FlowChannel } from '@/lib/flows/types';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChannelMark } from './channel-icons';
import { ConnectChannel } from './connect-channel';
import { NODE_META, channelNodeTypes, nodeColors, type NodeType } from './shared';

const GROUPS: { label: string; types: NodeType[] }[] = [
  { label: 'Conteúdo', types: ['message', 'send_list', 'start_flow'] },
  { label: 'IA', types: ['ai'] },
  { label: 'Lógica', types: ['actions', 'condition', 'randomizer', 'wait'] },
  { label: 'Atendimento', types: ['handoff', 'end'] },
  { label: 'Extras', types: ['note'] },
];

const CARD =
  'border-input hover:border-primary hover:text-primary focus-visible:border-primary flex min-h-12 items-center gap-3 rounded-lg border border-dashed px-3 py-2 text-left text-sm leading-snug outline-none transition-colors duration-150';

export function AddStepButton({ channel, hasStart, onStep, onTrigger }: {
  channel?: FlowChannel;
  hasStart: boolean;
  onStep: (type: NodeType) => void;
  onTrigger: () => void;
}) {
  const t = useTranslations('Flows.builder');
  const [open, setOpen] = useState(false);
  const [channels, setChannels] = useState(false);
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={t('addNode')} title={t('addNode')}
        className="bg-primary text-primary-foreground hover:bg-primary-hover flex size-[60px] items-center justify-center rounded-full shadow-[0_12px_24px_rgb(15_23_42_/_16%)] transition-colors duration-150 ease-in-out"
      >
        <Plus className={cn('size-7 transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-45')} />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={12} className="max-h-[min(42rem,var(--available-height))] w-[420px] max-w-[calc(100vw-2rem)] gap-4 overflow-y-auto rounded-xl p-5">
        <Group label="Passo inicial">
          <button type="button" className={CARD} onClick={pick(hasStart ? onTrigger : () => onStep('start'))}>
            <Zap className="size-5 shrink-0" style={{ color: nodeColors('start').solid }} aria-hidden />
            Gatilho
          </button>
        </Group>
        {GROUPS.map(({ label, types }) => (
          <Group key={label} label={label}>
            {channelNodeTypes(types, channel).map((type) => {
              const { icon: Icon } = NODE_META[type];
              return (
                <button key={type} type="button" className={CARD} onClick={pick(() => onStep(type))}>
                  {type === 'message'
                    ? <ChannelMark channel={channel} className="size-6" />
                    : <Icon className="size-5 shrink-0" style={{ color: nodeColors(type).solid }} aria-hidden />}
                  {t(`nodes.${type}.label`)}
                </button>
              );
            })}
            {types.includes('message') && (
              <button type="button" className={CARD} onClick={pick(() => setChannels(true))}>
                <Plus className="text-muted-foreground size-5 shrink-0" aria-hidden /> Canal
              </button>
            )}
          </Group>
        ))}
      </PopoverContent>
    </Popover>
    <ConnectChannel open={channels} onOpenChange={setChannels} />
    </>
  );
}

const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <section>
    <h3 className="text-muted-foreground mb-2 text-[13px]">{label}</h3>
    <div className="grid grid-cols-2 gap-2">{children}</div>
  </section>
);
