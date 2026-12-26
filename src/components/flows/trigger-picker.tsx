'use client';

/** The window "Iniciar automação quando…". */

import { UserRound } from 'lucide-react';

import { CONTACT_TRIGGERS } from '@/lib/flows/contact-trigger';
import { MAX_TRIGGERS, type TriggerId } from '@/lib/flows/triggers';
import { ChannelMark } from './channel-icons';
import { useFlowEditor } from './flow-editor-state';
import { PickerWindow } from './picker-window';
import { TRIGGERS, TriggerMark, triggersOf, type Triggers } from './triggers';

export function TriggerPicker({ triggers: { list, add, picking, setPicking } }: { triggers: Triggers }) {
  const { flow } = useFlowEditor();
  const instagram = flow.channel === 'instagram';
  const items = (ids: TriggerId[]) => ids.map((id) => ({
    id, over: TRIGGERS[id].name, title: TRIGGERS[id].when, icon: <TriggerMark type={id} channel={flow.channel} className="size-8" />,
  }));
  return (
    <PickerWindow
      open={picking} onOpenChange={setPicking} title="Iniciar automação quando…" search="Buscar gatilho" onPick={(id) => add(id as TriggerId)}
      full={list.length >= MAX_TRIGGERS ? `Este fluxo já tem ${MAX_TRIGGERS} gatilhos, que é o limite.` : undefined}
      categories={[
        {
          id: 'channel', name: instagram ? 'Instagram' : 'WhatsApp', items: items(triggersOf(flow.channel)),
          about: instagram ? 'O que a pessoa faz no seu Instagram para o fluxo começar.' : 'O que a pessoa faz no WhatsApp para o fluxo começar.',
          icon: <ChannelMark channel={flow.channel} className="size-5" />,
        },
        {
          id: 'contact', name: 'Eventos de contato', items: items(CONTACT_TRIGGERS),
          about: 'O que muda no cadastro da pessoa, dentro do CRM, para o fluxo começar.',
          icon: <UserRound className="size-5 p-px" strokeWidth={1.8} aria-hidden />,
        },
      ]}
    />
  );
}
