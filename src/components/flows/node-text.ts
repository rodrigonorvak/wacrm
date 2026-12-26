import { useTranslations } from 'next-intl';

import { summarizeNode, truncate, type BuilderNode, type NodeType } from './shared';

/**
 * Names a step the way a person would ("Enviar mensagem: Olá! Já te…").
 * The internal key never reaches the screen.
 */
export function useNodeTitle() {
  const t = useTranslations('Flows.builder');
  const tSummary = useTranslations('Flows.summary');
  return (node: Pick<BuilderNode, 'node_key' | 'config'> & { node_type: string }): string => {
    const label = t(`nodes.${node.node_type as NodeType}.label`);
    // A tag's summary is only an id, so its label says more.
    if (node.node_type === 'set_tag') return label;
    const summary = summarizeNode(node as BuilderNode, tSummary);
    return summary ? `${label}: ${truncate(summary, 44)}` : label;
  };
}
