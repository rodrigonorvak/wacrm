'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { AppSelect } from '@/components/ui/app-select';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/hooks/use-auth';
import { useIsMaster } from '@/hooks/use-is-master';
import { MetaLogo } from '@/components/settings/brand-logos';
import { companyHeaders } from '@/lib/company-header';
import { cn } from '@/lib/utils';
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
  const { accountId } = useAuth();
  const [state, setState] = useState<MetaAdsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const response = await fetch('/api/integrations/meta-ads', {
      cache: 'no-store',
      headers: companyHeaders(accountId),
    }).catch(() => null);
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
  }, [accountId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reload();
  }, [reload]);
  return { state, error, reload };
}

async function send(accountId: string | null, method: string, body?: Record<string, unknown>) {
  const response = await fetch('/api/integrations/meta-ads', {
    method,
    headers: { 'Content-Type': 'application/json', ...companyHeaders(accountId) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Não foi possível concluir.');
}

/** One line saying how the connection stands. */
export function metaAdsStatus(state: MetaAdsState): string {
  if (!state.connection) return 'Nenhuma conta conectada';
  return state.connection.ad_account_name ?? 'Conectado. Falta escolher a conta de anúncios.';
}

/** Connect button, ad account choice and disconnect. */
export function MetaAdsConnection({
  state,
  onChanged,
  plain = false,
}: {
  state: MetaAdsState;
  onChanged: () => Promise<void> | void;
  /** Inside the plugin screen, which already shows the logo and the status. */
  plain?: boolean;
}) {
  const isMaster = useIsMaster();
  const { accountId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<AdAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const connected = state.connection !== null;

  const loadAccounts = useCallback(async () => {
    const response = await fetch('/api/integrations/meta-ads/accounts', {
      cache: 'no-store',
      headers: companyHeaders(accountId),
    }).catch(() => null);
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
  }, [accountId]);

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
            await send(accountId, 'POST', { code });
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
      await send(accountId, 'DELETE');
      setAccounts(null);
    }, 'Meta Ads desconectado.');
  };

  const blocked = !state.available && !connected;
  return (
    <section className={cn(!plain && 'dash-panel p-5', 'flex flex-col gap-4')}>
      {!plain && (
        <div className="flex items-center gap-4">
          <MetaLogo className="size-9 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">Meta Ads</p>
            <p className="text-sm text-muted-foreground">{metaAdsStatus(state)}</p>
          </div>
        </div>
      )}
      <p className="max-w-[62ch] text-sm text-muted-foreground">
        {!connected && 'Entre com o Facebook e veja os números das campanhas aqui. O CRM só lê: não cria, não altera e não gasta. '}
        A administração da plataforma também vê os números da conta de anúncios escolhida.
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
                void run(() => send(accountId, 'PATCH', { ad_account_id: id }), 'Conta de anúncios escolhida.');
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

      {blocked ? (
        <p className="rounded-2xl bg-field p-4 text-sm text-foreground">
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
              {busy && <Loader2 className="size-4 animate-spin" />}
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
