'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button, buttonVariants } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/hooks/use-auth';
import { useIsMaster } from '@/hooks/use-is-master';
import { companyHeaders } from '@/lib/company-header';
import { cn } from '@/lib/utils';
import { InstagramLogo } from './brand-logos';
import { PluginScreen } from './plugin-screen';
import { SettingsBlock, SettingsRow } from './settings-row';

interface Connection {
  status: 'choosing' | 'connected' | 'error' | 'reconnect';
  username: string | null;
  external_account_id: string | null;
  token_expires_at: string | null;
  permissions: string[];
  last_error: string | null;
  last_event_at: string | null;
}
interface State {
  available: boolean;
  connection: Connection | null;
}
interface Account {
  id: string;
  username: string;
}

const URL = '/api/integrations/instagram';
const PERMISSIONS: [string, string][] = [
  ['instagram_basic', 'Ver o nome e os dados básicos da conta'],
  ['instagram_manage_messages', 'Receber e responder mensagens diretas'],
  ['instagram_manage_comments', 'Ler e responder comentários'],
];
const WARN_BEFORE_MS = 10 * 24 * 60 * 60 * 1000;

const date = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The callback leaves the reason in a short-lived cookie. */
function takeLoginError(): string | null {
  const match = /(?:^|; )crm\.instagram_error=([^;]*)/.exec(document.cookie);
  if (!match) return null;
  document.cookie = 'crm.instagram_error=; path=/settings; max-age=0';
  return decodeURIComponent(match[1]);
}

function statusLine(connection: Connection | null): string {
  if (!connection) return 'Nenhuma conta conectada';
  if (connection.status === 'choosing') return 'Falta escolher a conta';
  const name = `@${connection.username}`;
  if (connection.status === 'connected') return `Conectado: ${name}`;
  return connection.status === 'reconnect' ? `${name}: precisa reconectar` : `${name}: conexão incompleta`;
}

export function InstagramPlugin({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const result = useSearchParams().get('result');
  const { accountId } = useAuth();
  const isMaster = useIsMaster();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (method: string, query = '', body?: unknown) => {
    const response = await fetch(URL + query, {
      method,
      cache: 'no-store',
      headers: { ...companyHeaders(accountId), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    if (!response?.ok) throw new Error(data?.error ?? 'Não foi possível concluir. Verifique a internet e tente de novo.');
    return data;
  }, [accountId]);

  const load = useCallback(async () => {
    try {
      const data = (await call('GET')) as State;
      setState(data);
      setError(null);
      if (data.connection?.status === 'choosing') {
        setAccounts(((await call('GET', '?accounts=1')) as { accounts: Account[] }).accounts);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [call]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the request
    void load();
  }, [load]);

  useEffect(() => {
    if (!result) return;
    if (result === 'connected') toast.success('Instagram conectado!');
    else if (result === 'cancelled') toast.info('A conexão foi cancelada.');
    else if (result === 'expired') toast.error('A janela de conexão venceu. Tente de novo.');
    else if (result === 'failed') toast.error(takeLoginError() ?? 'Não foi possível conectar o Instagram.');
    router.replace('/settings?tab=plugins&plugin=instagram', { scroll: false });
  }, [result, router]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const connect = () => run(async () => {
    window.location.assign(((await call('POST')) as { url: string }).url);
    // Stays busy while the browser leaves the page.
    await new Promise((resolve) => setTimeout(resolve, 8000));
  });

  const choose = (id: string) => run(async () => {
    const { status } = (await call('PATCH', '', { external_account_id: id })) as { status: string };
    if (status === 'connected') {
      toast.success('Instagram conectado!');
      setAccounts(null);
    }
    await load();
  });

  const openAccounts = () => run(async () => {
    setAccounts(((await call('GET', '?accounts=1')) as { accounts: Account[] }).accounts);
  });

  const disconnect = async () => {
    if (!(await confirmAction('Desconectar o Instagram? As conversas continuam no CRM, mas novas mensagens param de chegar.'))) return;
    await run(async () => {
      const { noticesStopped } = (await call('DELETE')) as { noticesStopped: boolean };
      setAccounts(null);
      if (noticesStopped) toast.success('Instagram desconectado.');
      else toast.info('Desconectado do CRM. Para encerrar também na Meta, remova o aplicativo nas integrações do seu portfólio empresarial.');
      await load();
    });
  };

  const connection = state?.connection ?? null;
  const connected = connection?.status === 'connected';
  const expiresAt = connection?.token_expires_at ?? null;
  const [openedAt] = useState(() => Date.now());
  const expiresSoon = connected && !!expiresAt && new Date(expiresAt).getTime() - openedAt < WARN_BEFORE_MS;

  return (
    <PluginScreen
      onBack={onBack}
      logo={<InstagramLogo className="size-9" />}
      title="Instagram"
      status={error ?? (state ? statusLine(connection) : undefined)}
      action={connected ? <Link href="/inbox" className={buttonVariants({ size: 'lg' })}>Abrir conversas</Link> : null}
    >
      {!state && !error && <div className="crm-skeleton h-24 rounded-2xl" aria-busy="true" />}
      {error && !state && <Button variant="outline" onClick={() => void load()}>Tentar de novo</Button>}
      {state && (
        <div className="space-y-10 max-lg:space-y-3">
          {connection && (connection.last_error || expiresSoon) && (
            <SettingsBlock>
              <p role="alert" className="max-w-[62ch] rounded-2xl bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                {connection.last_error ?? `O acesso vence em ${date(expiresAt!)}. Reconecte antes para não parar de receber mensagens.`}
              </p>
            </SettingsBlock>
          )}

          {accounts && (
            <SettingsBlock title="Qual conta usar no CRM?" description="Cada empresa conecta uma conta do Instagram.">
              <ul className="-mx-3 max-w-lg">
                {accounts.map((account) => {
                  const current = connected && account.id === connection?.external_account_id;
                  return (
                    <li key={account.id}>
                      <button
                        type="button"
                        disabled={busy || current}
                        onClick={() => void choose(account.id)}
                        className={cn(
                          'flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-3 text-left text-[15px] text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                          !current && 'hover:bg-field/60 disabled:opacity-60',
                        )}
                      >
                        <span className="min-w-0 truncate">@{account.username}</span>
                        {current ? <Check className="size-4 text-primary" /> : <span className="text-sm font-medium text-primary">Usar esta</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </SettingsBlock>
          )}

          {connection && connection.status !== 'choosing' && (
            <SettingsBlock>
              <div className="divide-y divide-border">
                <SettingsRow
                  title="Conta"
                  description={`@${connection.username}`}
                  action={!accounts && connection.status !== 'reconnect' && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void openAccounts()}>Trocar</Button>
                  )}
                />
                <SettingsRow
                  title="Último aviso recebido"
                  description={connection.last_event_at ? date(connection.last_event_at) : 'Nenhum ainda. Mande uma mensagem de outra conta para testar.'}
                />
                <SettingsRow title="Permissões">
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {PERMISSIONS.map(([id, label]) => {
                      const granted = connection.permissions.includes(id);
                      return (
                        <li key={id} className={granted ? 'text-foreground' : 'text-muted-foreground'}>
                          {label}{granted ? '' : ' (não liberada)'}
                        </li>
                      );
                    })}
                  </ul>
                </SettingsRow>
              </div>
            </SettingsBlock>
          )}

          <SettingsBlock>
            {!connection && (
              <div className="mb-5 max-w-[62ch] space-y-3 text-sm text-muted-foreground">
                <p>As mensagens diretas chegam na Caixa de Entrada e a equipe responde por lá, em até 24 horas depois da última mensagem da pessoa.</p>
                <p>Você precisa de uma conta profissional do Instagram. A senha é digitada na página da Meta e o CRM não tem acesso a ela.</p>
              </div>
            )}
            {!state.available && (
              <p className="mb-4 max-w-[62ch] rounded-2xl bg-field p-4 text-sm text-foreground">
                {isMaster ? (
                  <>Falta o Config ID do Instagram. Cole o número em{' '}
                    <Link className="underline" href="/settings?tab=apps">Configurações → Apps</Link>.</>
                ) : 'A conexão com o Instagram ainda não foi liberada pelo administrador da plataforma.'}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {state.available && (
                <Button
                  size={connection ? undefined : 'lg'}
                  variant={connection && connection.status !== 'reconnect' ? 'outline' : 'default'}
                  disabled={busy}
                  onClick={() => void connect()}
                >
                  {busy && <Loader2 className="size-4 animate-spin" />}
                  {connection ? 'Reconectar' : 'Conectar Instagram'}
                </Button>
              )}
              {connection?.status === 'error' && connection.external_account_id && (
                <Button disabled={busy} onClick={() => void choose(connection.external_account_id!)}>Tentar de novo</Button>
              )}
              {connection && (
                <Button variant="outline" disabled={busy} onClick={() => void disconnect()}>Desconectar</Button>
              )}
            </div>
          </SettingsBlock>
        </div>
      )}
    </PluginScreen>
  );
}
