'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { companyHeaders } from '@/lib/company-header';
import { createClient } from '@/lib/supabase/client';
import { loadFacebookSdk } from '@/lib/facebook-sdk';
import { Button, buttonVariants } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { WhatsAppLogo } from './brand-logos';
import { PluginScreen } from './plugin-screen';
import { SettingsBlock, SettingsRow } from './settings-row';

interface EmbeddedConfig {
  available: boolean;
  /** The lookup itself failed, so availability is unknown. */
  failed?: boolean;
  appId?: string;
  configId?: string;
  apiVersion?: string;
}

interface ConnectionStatus {
  connected: boolean;
  /** A number was saved, even if it stopped answering. */
  configured: boolean;
  phone: string | null;
  name: string | null;
  message: string | null;
}

/** Meta Business Suite, the same payment step as the connection window. */
const META_PAYMENT_METHODS_URL = 'https://business.facebook.com/billing_hub/payment_methods';

/** Connects a WhatsApp number through Meta's own window. No token is ever typed here. */
export function WhatsAppPlugin({ onBack, onChanged }: { onBack: () => void; onChanged: () => void }) {
  const { accountId, canEditSettings, isSupportSession } = useAuth();
  const [config, setConfig] = useState<EmbeddedConfig | null>(null);
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [mirror, setMirror] = useState<boolean | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [problems, setProblems] = useState<string[] | null>(null);
  const pending = useRef<{
    code?: string;
    waba?: string;
    phone?: string;
    coexistence?: boolean;
  }>({});

  const refresh = useCallback(async () => {
    const [cfg, conn] = await Promise.all([
      fetch('/api/whatsapp/embedded/config', { headers: companyHeaders(accountId) })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/api/whatsapp/config', { headers: companyHeaders(accountId) }).then((r) => r.json()).catch(() => null),
    ]);
    setConfig(cfg ?? { available: false, failed: true });
    setStatus({
      connected: !!conn?.connected,
      configured: !!conn && conn.reason !== 'no_config' && conn.reason !== 'no_account',
      phone: conn?.phone_info?.display_phone_number ?? null,
      name: conn?.phone_info?.verified_name ?? null,
      message: conn?.message ?? null,
    });
    onChanged();
  }, [accountId, onChanged]);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void createClient()
      .from('whatsapp_config')
      .select('mirror_inbound_media, history_progress, history_error')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive || !data) return;
        setMirror(data.mirror_inbound_media !== false);
        setHistory(
          data.history_error ??
            (data.history_progress === null
              ? null
              : data.history_progress < 100
                ? `Importando: ${data.history_progress}%. Pode levar algumas horas.`
                : 'Importadas para a Caixa de Entrada.'),
        );
      });
    return () => {
      alive = false;
    };
  }, [accountId, status?.configured]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const complete = useCallback(async () => {
    const { code, waba, phone, coexistence } = pending.current;
    // The number may be missing (coexistence); the server finds it in the account.
    if (!code || !waba) return;
    pending.current = {};
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp/embedded/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...companyHeaders(accountId) },
        body: JSON.stringify({
          code,
          waba_id: waba,
          phone_number_id: phone,
          coexistence: !!coexistence,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Falha ao concluir a conexão.');
      if (data.pin) {
        toast.info(`Número ativado. Anote o PIN: ${data.pin}`, {
          description: 'A Meta pede esse PIN se você ativar o número de novo em outro lugar.',
          duration: Infinity,
          closeButton: true,
        });
      }
      if (data.registration_error) {
        toast.error(`Número salvo, mas a Meta não ativou: ${data.registration_error}`);
      } else if (data.webhook_error) {
        toast.error(`Número conectado, mas as mensagens ainda não chegam ao CRM: ${data.webhook_error}`);
      } else {
        toast.success('WhatsApp conectado!');
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao concluir a conexão.');
    } finally {
      setBusy(false);
    }
  }, [accountId, refresh]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!/^https:\/\/([\w-]+\.)*facebook\.com$/.test(event.origin)) return;
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const msg = data as {
        type?: string;
        event?: string;
        data?: { phone_number_id?: string; waba_id?: string; waba_ids?: string[]; error_message?: string };
      };
      if (msg?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (msg.event?.startsWith('FINISH')) {
        pending.current.waba = msg.data?.waba_id ?? msg.data?.waba_ids?.[0];
        pending.current.phone = msg.data?.phone_number_id;
        pending.current.coexistence = msg.event.includes('WHATSAPP_BUSINESS_APP');
        void complete();
      } else if (msg.event === 'CANCEL') {
        setBusy(false);
      } else if (msg.event === 'ERROR') {
        setBusy(false);
        toast.error(msg.data?.error_message ?? 'Erro no cadastro do WhatsApp.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [complete]);

  const connect = async () => {
    if (!config?.available || !config.appId || !config.configId) return;
    setBusy(true);
    pending.current = {};
    try {
      const fb = await loadFacebookSdk(config.appId, config.apiVersion ?? 'v21.0');
      fb.login(
        (res) => {
          const code = res.authResponse?.code;
          if (!code) {
            setBusy(false);
            return;
          }
          pending.current.code = code;
          void complete();
        },
        {
          config_id: config.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            featureType: 'whatsapp_business_app_onboarding',
            sessionInfoVersion: '3',
          },
        },
      );
    } catch (err) {
      setBusy(false);
      toast.error(err instanceof Error ? err.message : 'Falha ao iniciar a conexão.');
    }
  };

  const disconnect = async () => {
    const ok = await confirmAction({
      title: 'Desconectar o WhatsApp?',
      description: 'As mensagens param de chegar ao CRM. As conversas que já estão aqui continuam.',
      confirmLabel: 'Desconectar',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp/config', { method: 'DELETE', headers: companyHeaders(accountId) });
      if (!res.ok) throw new Error('Falha ao desconectar.');
      toast.success('WhatsApp desconectado.');
      setProblems(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao desconectar.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/whatsapp/config/verify-registration', { headers: companyHeaders(accountId) });
      const data = (await res.json()) as {
        live?: boolean;
        errors?: string[];
        message?: string;
        last_registration_error?: string | null;
      };
      if (data.live) {
        setProblems([]);
        return;
      }
      setProblems(
        data.errors?.length
          ? data.errors
          : [data.last_registration_error ?? data.message ?? 'A Meta ainda não ativou este número. Clique em Reconectar.'],
      );
    } catch {
      toast.error('Não foi possível verificar agora.');
    } finally {
      setChecking(false);
    }
  };

  const toggleMirror = async (next: boolean) => {
    if (!accountId) return;
    const previous = mirror;
    setMirror(next);
    const { error } = await createClient()
      .from('whatsapp_config')
      .update({ mirror_inbound_media: next })
      .eq('account_id', accountId);
    if (error) {
      setMirror(previous);
      toast.error('Não foi possível salvar.');
    }
  };

  return (
    <PluginScreen
      onBack={onBack}
      logo={<WhatsAppLogo className="size-9" />}
      title="WhatsApp"
      status={
        !status
          ? undefined
          : status.connected
            ? [status.phone, status.name].filter(Boolean).join(' · ') || 'Conectado'
            : status.configured
              ? (status.message ?? 'A conexão parou de funcionar.')
              : 'Nenhum número conectado'
      }
      action={
        canEditSettings && config?.available && status ? (
          <Button size="lg" variant={status.connected ? 'outline' : 'default'} onClick={connect} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {status.connected || status.configured ? 'Reconectar' : 'Conectar'}
          </Button>
        ) : null
      }
    >
      {!config || !status ? (
        <div className="space-y-2" aria-busy="true">
          <div className="crm-skeleton h-14 rounded-2xl" />
          <div className="crm-skeleton h-14 rounded-2xl" />
        </div>
      ) : (
        <SettingsBlock>
          {!config.available && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-field p-4 text-sm text-foreground">
              <p className="min-w-0 flex-1 basis-64">
                {config.failed
                  ? 'Não foi possível falar com a Meta agora.'
                  : 'A conexão ainda não foi liberada pela administração da plataforma.'}
              </p>
              <Button variant="outline" onClick={() => void refresh()}>
                Tentar de novo
              </Button>
            </div>
          )}

          {!status.configured ? (
            <p className="text-sm text-muted-foreground">
              Você entra com o Facebook, escolhe o número e pronto. Dá para continuar usando o WhatsApp no celular ao
              mesmo tempo.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {!isSupportSession && <SettingsRow
                title="Guardar cópia dos anexos recebidos"
                description="Fotos, áudios e documentos continuam abrindo mesmo depois que a Meta os apaga."
                action={
                  <Switch
                    checked={mirror ?? true}
                    disabled={!canEditSettings || mirror === null}
                    onCheckedChange={(next) => void toggleMirror(next)}
                    aria-label="Guardar cópia dos anexos recebidos"
                  />
                }
              />}
              {history && <SettingsRow title="Conversas antigas do celular" description={history} />}
              <SettingsRow
                title="Verificar a conexão"
                description="Confere com a Meta se as mensagens estão chegando ao CRM."
                action={
                  <Button variant="outline" onClick={() => void verify()} disabled={checking}>
                    {checking && <Loader2 className="size-4 animate-spin" />}
                    Verificar
                  </Button>
                }
              >
                {problems && (
                  <div role="status" className="crm-page-enter mt-3 text-sm">
                    {problems.length === 0 ? (
                      <p className="text-emerald-600">Tudo certo. O número está ativo.</p>
                    ) : (
                      <ul className="space-y-1 text-destructive">
                        {problems.map((problem) => (
                          <li key={problem} className="wrap-anywhere">{problem}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </SettingsRow>
              <SettingsRow
                title="Forma de pagamento"
                description="A Meta cobra os disparos direto no seu cartão."
                action={
                  <a
                    href={META_PAYMENT_METHODS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: 'outline' })}
                  >
                    Abrir na Meta
                    <ArrowUpRight className="size-4" />
                  </a>
                }
              />
              {canEditSettings && (
                <SettingsRow
                  title="Desconectar"
                  description="As conversas continuam aqui, mas novas mensagens param de chegar."
                  action={
                    <Button variant="ghost" className="text-destructive" onClick={() => void disconnect()} disabled={busy}>
                      Desconectar
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </SettingsBlock>
      )}
    </PluginScreen>
  );
}
