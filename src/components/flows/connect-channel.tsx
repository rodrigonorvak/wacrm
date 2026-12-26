'use client';

/** The channels the company can use in flows, and whether each one is on. */

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { companyHeaders } from '@/lib/company-header';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ChannelMark, type FlowChannel } from './channel-icons';
import { useFlowEditor } from './flow-editor-state';

type State = { on: boolean; detail: string };
const CHANNELS: { id: Extract<FlowChannel, 'whatsapp' | 'instagram'>; name: string; url: string }[] = [
  { id: 'whatsapp', name: 'WhatsApp', url: '/api/whatsapp/config' },
  { id: 'instagram', name: 'Instagram', url: '/api/integrations/instagram' },
];

const read = (id: string, data: Record<string, never> | null): State => {
  if (!data) return { on: false, detail: 'Não foi possível conferir agora' };
  if (id === 'whatsapp') {
    const { connected, phone_info } = data as { connected?: boolean; phone_info?: { display_phone_number?: string } };
    return connected ? { on: true, detail: phone_info?.display_phone_number ?? 'Conectado' } : { on: false, detail: 'Não conectado' };
  }
  const { connection } = data as { connection?: { status: string; username?: string } | null };
  if (connection?.status === 'connected') return { on: true, detail: `@${connection.username}` };
  return { on: false, detail: connection ? 'A conexão precisa de atenção' : 'Não conectado' };
};

export function ConnectChannel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="text-xl font-semibold">Conectar canal</DialogTitle>
        <Channels />
      </DialogContent>
    </Dialog>
  );
}

function Channels() {
  const { flow } = useFlowEditor();
  const [states, setStates] = useState<Record<string, State>>({});
  useEffect(() => {
    let gone = false;
    for (const { id, url } of CHANNELS) {
      void fetch(url, { cache: 'no-store', headers: companyHeaders(flow.account_id) })
        .then((response) => (response.ok ? response.json() : null)).catch(() => null)
        .then((data) => { if (!gone) setStates((now) => ({ ...now, [id]: read(id, data) })); });
    }
    return () => { gone = true; };
  }, [flow.account_id]);
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {CHANNELS.map(({ id, name }) => (
          <li key={id} className="border-input flex items-center gap-3 rounded-lg border px-4 py-3.5">
            <ChannelMark channel={id} className="size-8" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{name}</span>
              <span className="text-muted-foreground block truncate text-[13px]">{states[id]?.detail ?? 'Conferindo…'}</span>
            </span>
            {states[id] && (
              <Link href={`/settings?tab=plugins&plugin=${id}`} target="_blank" className="text-primary flex min-h-9 items-center text-sm hover:underline">{states[id].on ? 'Ver conexão' : 'Conectar'}</Link>
            )}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-[13px] leading-relaxed">Cada fluxo conversa por um canal só, escolhido quando ele é criado. Para outro canal, crie outro fluxo.</p>
    </>
  );
}
