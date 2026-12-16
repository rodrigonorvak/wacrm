'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Loader2, Megaphone } from 'lucide-react';

import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { useIsMaster } from '@/hooks/use-is-master';
import { loadFacebookSdk } from '@/lib/facebook-sdk';
import type { AdAccount } from '@/lib/meta-ads';

export interface MetaAdsState {
  available: boolean;
  appId?: string;
  configId?: string;
  apiVersion?: string;
  connection: {
    ad_account_id: string | null;
    ad_account_name: string | null;
    currency: string | null;
  } | null;
}

export function useMetaAds() {
  const [state, setState] = useState<MetaAdsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const response = await fetch('/api/integrations/meta-ads', { cache: 'no-store' }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (response?.ok && data) {
      setState(data as MetaAdsState);
      setError(null);
    } else {
      setError(
        response?.status === 403
          ? 'Só administradores da conta podem ver os anúncios.'
          : 'Não foi possível carregar a conexão com o Meta Ads.',
      );
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reload();
  }, [reload]);
  return { state, error, reload };
}

async function send(method: string, body?: Record<string, unknown>) {
  const response = await fetch('/api/integrations/meta-ads', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Não foi possível concluir.');
}

/** Connect button, ad account choice and disconnect. */
export function MetaAdsConnection({
  state,
  onChanged,
}: {
  state: MetaAdsState;
  onChanged: () => Promise<void> | void;
}) {
  const isMaster = useIsMaster();
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<AdAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const connected = state.connection !== null;

  const loadAccounts = useCallback(async () => {
    const response = await fetch('/api/integrations/meta-ads/accounts', { cache: 'no-store' }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (response?.ok && data) {
      setAccounts(data.accounts as AdAccount[]);
      setAccountsError(null);
    } else {
      setAccountsError(
        data?.reconnect
          ? 'O acesso venceu ou foi retirado na Meta. Clique em Reconectar.'
          : (data?.error ?? 'Não foi possível listar as contas de anúncios.'),
      );
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when connected
    if (connected) void loadAccounts();
  }, [connected, loadAccounts]);

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!state.appId || !state.configId) return;
    setBusy(true);
    try {
      const fb = await loadFacebookSdk(state.appId, state.apiVersion ?? 'v21.0');
      fb.login(
        (res) => {
          const code = res.authResponse?.code;
          if (!code) {
            setBusy(false);
            return;
          }
          void run(async () => {
            await send('POST', { code });
            await loadAccounts();
          }, 'Meta Ads conectado!');
        },
        { config_id: state.configId, response_type: 'code', override_default_response_type: true },
      );
    } catch (err) {
      setBusy(false);
      toast.error(err instanceof Error ? err.message : 'Falha ao iniciar a conexão.');
    }
  };

  const disconnect = async () => {
    if (!(await confirmAction('Desconectar o Meta Ads desta conta?'))) return;
    await run(async () => {
      await send('DELETE');
      setAccounts(null);
    }, 'Meta Ads desconectado.');
  };

  return (
    <section className="dash-panel flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600">
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">Meta Ads</p>
          <p className="text-sm text-muted-foreground">
            {!connected
              ? 'Entre com o Facebook e veja os números das campanhas aqui. O CRM só lê: não cria, não altera e não gasta.'
              : (state.connection?.ad_account_name ?? 'Conectado. Falta escolher a conta de anúncios.')}
          </p>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        A administração da plataforma também vê os números da conta de anúncios escolhida aqui.
      </p>

      {connected && accountsError && <p className="text-sm text-red-600">{accountsError}</p>}

      {connected && accounts && accounts.length > 0 && (
        <div className="max-w-md space-y-1.5">
          <p className="text-sm font-medium text-foreground">Conta de anúncios</p>
          <AppSelect
            value={state.connection?.ad_account_id ?? ''}
            disabled={busy}
            onChange={(id) => {
              if (id && id !== state.connection?.ad_account_id) {
                void run(() => send('PATCH', { ad_account_id: id }), 'Conta de anúncios escolhida.');
              }
            }}
          >
            <option value="" disabled>
              Escolha uma conta
            </option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </AppSelect>
        </div>
      )}

      {!state.available && !connected ? (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          {isMaster ? (
            <>
              Falta o Config ID de anúncios. Crie uma configuração de login na Meta com a permissão{' '}
              <strong>ads_read</strong> e cole o número em{' '}
              <Link className="underline" href="/settings?tab=apps">
                Configurações → Apps
              </Link>
              .
            </>
          ) : (
            'A conexão com o Meta Ads ainda não foi liberada pelo administrador da plataforma.'
          )}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {state.available && (
            <Button onClick={connect} disabled={busy} variant={connected ? 'outline' : 'default'}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {connected ? 'Reconectar' : 'Conectar Meta Ads'}
            </Button>
          )}
          {connected && (
            <Button variant="outline" onClick={disconnect} disabled={busy}>
              Desconectar
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
