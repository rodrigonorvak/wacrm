'use client';

/** Older steps carry one content each. This turns one into a message, that takes several. */

import { useState } from 'react';

import { upgradeTagStep } from '@/lib/flows/actions';
import { upgradeToMessage } from '@/lib/flows/message';
import { useFlowEditor } from '../flow-editor-state';
import type { BuilderNode } from '../shared';
import { ADD } from './message-buttons';

export function UpgradeStep({ node }: { node: BuilderNode }) {
  const { flow, updateNode } = useFlowEditor();
  const [refused, setRefused] = useState(false);
  if (node.node_type === 'set_tag') {
    return (
      <button type="button" className={ADD} onClick={() => updateNode(node.node_key, { node_type: 'actions', config: upgradeTagStep(node.config) as unknown as Record<string, unknown> })}>
        Juntar outras ações neste passo
      </button>
    );
  }
  if (!['send_message', 'send_buttons', 'send_media', 'collect_input'].includes(node.node_type)) return null;
  return (
    <div>
      <button
        type="button" className={ADD}
        onClick={() => {
          const config = upgradeToMessage(node.node_type, node.config, flow.channel);
          if (config) updateNode(node.node_key, { node_type: 'message', config: config as unknown as Record<string, unknown> });
          else setRefused(true);
        }}
      >
        Juntar outros conteúdos neste passo
      </button>
      {refused && <p className="mt-1.5 text-xs text-[var(--flow-no)]">Tire o cabeçalho e o rodapé antes: a mensagem com vários conteúdos não usa os dois.</p>}
    </div>
  );
}
