'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SettingsBlock } from './settings-row';

const URL = '/api/platform-admin/data-requests';

interface PendingDeletion {
  id: string;
  code: string;
  meta_user_id: string | null;
  created_at: string;
}

/** Deletions Meta sent and no connection matched. Hidden when there is nothing to do. */
export function DataDeletionRequests() {
  const [requests, setRequests] = useState<PendingDeletion[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(URL, { cache: 'no-store' }).catch(() => null);
    const body = await response?.json().catch(() => null);
    setFailed(!response?.ok);
    if (response?.ok) setRequests(body?.requests ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  const resolve = async (request: PendingDeletion) => {
    const ok = await confirmAction({
      title: 'Os dados já foram apagados?',
      description: `Quem consultar o código ${request.code} vai ver que a exclusão terminou.`,
      confirmLabel: 'Sim, marcar como concluído',
      cancelLabel: 'Voltar',
      destructive: false,
    });
    if (!ok) return;
    setBusy(true);
    const response = await fetch(URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: request.id }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) toast.success('Pedido concluído.');
    else toast.error('Não foi possível concluir. Tente de novo.');
    await load();
  };

  if (failed) {
    return (
      <SettingsBlock title="Pedidos de exclusão de dados">
        <p className="text-sm text-muted-foreground">Não foi possível carregar os pedidos.</p>
        <Button variant="outline" className="mt-3" onClick={() => void load()}>Tentar de novo</Button>
      </SettingsBlock>
    );
  }
  if (requests.length === 0) return null;
  return (
    <SettingsBlock
      title="Pedidos de exclusão de dados"
      description="A Meta avisou, mas o CRM não reconheceu a conexão. Apague os dados e marque como concluído."
    >
      <ul className="space-y-4">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-mono text-sm text-foreground">{request.code}</p>
              <p className="text-sm text-muted-foreground wrap-anywhere">
                {new Date(request.created_at).toLocaleDateString('pt-BR')}, ID na Meta {request.meta_user_id}
              </p>
            </div>
            <Button variant="outline" disabled={busy} onClick={() => void resolve(request)}>Marcar como concluído</Button>
          </li>
        ))}
      </ul>
    </SettingsBlock>
  );
}
