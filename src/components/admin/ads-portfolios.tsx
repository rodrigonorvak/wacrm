'use client';

import { useState } from 'react';
import { Loader2, Megaphone, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { loadFacebookSdk } from '@/lib/facebook-sdk';
import type { PlatformAdsConnection } from '@/lib/platform-ads';

export interface AdsLogin {
  appId: string;
  configId: string;
  apiVersion: string;
}

/** The company's Meta portfolios: each Facebook login releases one. */
export function AdsPortfolios({
  login,
  connections,
  onChanged,
}: {
  login: AdsLogin | null;
  connections: PlatformAdsConnection[];
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  const send = async (url: string, init: RequestInit, success: (data: { accounts?: number }) => string) => {
    setBusy(true);
    try {
      const response = await fetch(url, init);
      const data = (await response.json().catch(() => ({}))) as { error?: string; accounts?: number };
      if (!response.ok) throw new Error(data.error ?? 'Não foi possível concluir.');
      toast.success(success(data));
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!login) return;
    setBusy(true);
    try {
      const fb = await loadFacebookSdk(login.appId, login.apiVersion);
      fb.login(
        (res) => {
          const code = res.authResponse?.code;
          if (!code) {
            setBusy(false);
            return;
          }
          void send(
            '/api/platform-admin/ads',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code }),
            },
            (data) =>
              data.accounts === 1
                ? '1 conta de anúncios conectada.'
                : `${data.accounts} contas de anúncios conectadas.`,
          );
        },
        { config_id: login.configId, response_type: 'code', override_default_response_type: true },
      );
    } catch (err) {
      setBusy(false);
      toast.error(err instanceof Error ? err.message : 'Falha ao iniciar a conexão.');
    }
  };

  const disconnect = async (connection: PlatformAdsConnection) => {
    if (!(await confirmAction(`Desconectar ${connection.name}? As contas dele saem deste painel.`))) return;
    await send(
      `/api/platform-admin/ads?connection=${encodeURIComponent(connection.id)}`,
      { method: 'DELETE' },
      () => 'Portfólio desconectado.',
    );
  };

  return (
    <section className="dash-panel p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600">
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="font-medium text-foreground">Portfólios da Meta</h3>
          <p className="text-sm text-muted-foreground">
            Cada entrada com o Facebook libera um portfólio. O painel só lê: não cria, não altera e não gasta.
          </p>
        </div>
        {login ? (
          <Button onClick={connect} disabled={busy} variant={connections.length > 0 ? 'outline' : 'default'}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            {connections.length > 0 ? 'Conectar outro portfólio' : 'Conectar portfólio'}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Falta o Config ID de anúncios em Configurações → Apps.</p>
        )}
      </div>
      {connections.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {connections.map((connection) => (
            <li key={connection.id} className="flex items-center gap-3 py-2 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{connection.name}</p>
                <p className="text-xs text-muted-foreground">
                  {connection.accounts} {connection.accounts === 1 ? 'conta' : 'contas'}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label={`Desconectar ${connection.name}`}
                onClick={() => void disconnect(connection)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
