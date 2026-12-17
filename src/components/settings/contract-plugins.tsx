'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AppSelect } from '@/components/ui/app-select';
import { ContractModels } from './contract-models';
import { AsaasLogo, AutentiqueLogo } from './brand-logos';
import { InvoiceWhatsApp, type InvoiceWhatsAppState } from './invoice-whatsapp';
import { PluginScreen } from './plugin-screen';
import { SettingsBlock } from './settings-row';

export interface ContractPluginState extends InvoiceWhatsAppState {
  asaas_env: 'sandbox' | 'production';
  asaas_key_saved: boolean;
  autentique_key_saved: boolean;
  autentique_webhook_secret_saved: boolean;
  autentique_sandbox: boolean;
  contractor_name: string;
  contractor_email: string;
  contractor_phone: string;
  contractor_document: string;
  contractor_rg: string;
  contractor_cpf: string;
  contractor_address: string;
  email_sender_id: string | null;
  contract_title: string;
  contract_template: string;
  app_download_url: string;
  default_app_url: string;
  webhook_url: string;
  senders: { id: string; name: string; from_email: string }[];
  variables: { key: string; label: string }[];
  conditions: { key: string; label: string }[];
  missing: string[];
}

export function useContractPlugin() {
  const [state, setState] = useState<ContractPluginState | null>(null);
  const reload = useCallback(async () => {
    const response = await fetch('/api/contracts/plugin', { cache: 'no-store' });
    if (response.ok) setState((await response.json()) as ContractPluginState);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reload();
  }, [reload]);
  return { state, reload };
}

async function save(body: Record<string, unknown>): Promise<{ ok: boolean; test?: string }> {
  const response = await fetch('/api/contracts/plugin', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; test?: string };
  if (!response.ok) {
    toast.error(data.error ?? 'Não foi possível salvar.');
    return { ok: false };
  }
  return { ok: true, test: data.test };
}

function SecretField({
  label,
  saved,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  saved: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={saved ? 'Salva. Cole outra só para trocar' : placeholder}
      />
    </div>
  );
}

export function AsaasPlugin({ onBack }: { onBack: () => void }) {
  const { state, reload } = useContractPlugin();
  const [key, setKey] = useState('');
  const [env, setEnv] = useState<'sandbox' | 'production' | null>(null);
  const [busy, setBusy] = useState(false);
  if (!state) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  const currentEnv = env ?? state.asaas_env;

  const submit = async (test = false) => {
    setBusy(true);
    const result = await save({ asaas_env: currentEnv, ...(key.trim() ? { asaas_key: key.trim() } : {}), test });
    setBusy(false);
    if (!result.ok) return;
    setKey('');
    toast.success(result.test ?? 'Asaas salvo');
    await reload();
  };

  return (
    <PluginScreen
      onBack={onBack}
      logo={<AsaasLogo className="size-9" />}
      title="Asaas"
      status={state.asaas_key_saved ? (state.asaas_env === 'production' ? 'Conectado' : 'Conectado em modo teste') : 'Ainda não conectado'}
    >
      <div className="space-y-10 max-lg:space-y-3">
        <SettingsBlock title="Conexão"><div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Ambiente</Label>
            <AppSelect value={currentEnv} onChange={(value) => setEnv(value === 'production' ? 'production' : 'sandbox')}>
              <option value="sandbox">Teste, sem cobrança real</option>
              <option value="production">Produção, com cobranças reais</option>
            </AppSelect>
            <p className="text-sm text-muted-foreground">A chave de teste só funciona em Teste, e a de produção só em Produção.</p>
          </div>
          <SecretField label="Chave de API" saved={state.asaas_key_saved} value={key} onChange={setKey} placeholder="Cole aqui a chave do Asaas" />
          <p className="rounded-2xl bg-field p-4 text-sm text-foreground">
            Ao gerar a chave no Asaas, deixe <b>desmarcada</b> a opção de saque (Pix, TED, Pague Contas). A automação só cria clientes e cobranças.
          </p>
        </div></SettingsBlock>
        <SettingsBlock title="O que o CRM configura em cada cliente"><div className="space-y-4">
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            <li>Mensalidade com valor, prazo e dia de vencimento combinados.</li>
            <li>Primeiros meses com valor diferente e o primeiro pagamento em 2x ou para depois, quando combinado.</li>
            <li>Aviso no WhatsApp 5 dias antes de cada vencimento.</li>
            <li>Sem aviso quando mudar valor ou dados da cobrança.</li>
          </ul>
        </div></SettingsBlock>
        <InvoiceWhatsApp state={state} onToggle={async (on) => (await save({ invoice_whatsapp: on })).ok} reload={reload} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void submit(false)} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Salvar
          </Button>
          <Button variant="outline" onClick={() => void submit(true)} disabled={busy || (!state.asaas_key_saved && !key)}>
            Testar conexão
          </Button>
        </div>
      </div>
    </PluginScreen>
  );
}

export function AutentiquePlugin({ onBack }: { onBack: () => void }) {
  const { state, reload } = useContractPlugin();
  const [form, setForm] = useState<Partial<ContractPluginState>>({});
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  if (!state) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  const value = <K extends keyof ContractPluginState>(field: K) => (form[field] ?? state[field]) as ContractPluginState[K];
  const set = (field: keyof ContractPluginState, next: unknown) => setForm((current) => ({ ...current, [field]: next }));

  const submit = async (test = false) => {
    setBusy(true);
    const result = await save({
      ...form,
      ...(key.trim() ? { autentique_key: key.trim() } : {}),
      ...(secret.trim() ? { autentique_webhook_secret: secret.trim() } : {}),
      test,
    });
    setBusy(false);
    if (!result.ok) return;
    setKey('');
    setSecret('');
    setForm({});
    toast.success(result.test ?? 'Autentique salvo');
    await reload();
  };

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    toast.success('Copiado');
  };

  return (
    <PluginScreen
      onBack={onBack}
      logo={<AutentiqueLogo className="size-9" />}
      title="Autentique"
      status={state.autentique_key_saved ? (state.autentique_sandbox ? 'Conectado em modo teste' : 'Conectado') : 'Ainda não conectado'}
    >
      <div className="space-y-10 max-lg:space-y-3">
        <SettingsBlock title="Conexão"><div className="space-y-4">
          <SecretField label="Chave de API" saved={state.autentique_key_saved} value={key} onChange={setKey} placeholder="Cole aqui a chave da Autentique" />
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium text-foreground">Modo teste</span>
              <span className="block text-sm text-muted-foreground">Documentos de teste não gastam créditos e somem depois de alguns dias. Desligue para valer de verdade.</span>
            </span>
            <Switch checked={value('autentique_sandbox')} onCheckedChange={(checked) => set('autentique_sandbox', checked)} />
          </label>
        </div></SettingsBlock>

        <SettingsBlock
          title="Aviso de assinatura"
          description="Opcional, mas deixa tudo instantâneo. Sem ele, o CRM confere as assinaturas a cada 10 minutos."
        ><div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>No painel da Autentique, vá em Configurações › Webhooks e crie um novo.</li>
            <li>Cole este endereço e marque só o evento document.finished.</li>
            <li>Se a Autentique mostrar um segredo, cole abaixo. Se não, deixe em branco.</li>
          </ol>
          <div className="flex items-center gap-2 rounded-2xl bg-field py-1.5 pr-1.5 pl-4">
            <code className="min-w-0 flex-1 truncate text-sm">{state.webhook_url}</code>
            <Button size="icon-sm" variant="ghost" onClick={() => copy(state.webhook_url)} aria-label="Copiar endereço">
              <Copy className="size-4" />
            </Button>
          </div>
          <SecretField label="Segredo do webhook" saved={state.autentique_webhook_secret_saved} value={secret} onChange={setSecret} placeholder="Cole o segredo do webhook" />
        </div></SettingsBlock>

        <SettingsBlock title="Você, como contratado" description="Entra automaticamente no contrato e recebe o seu link de assinatura. Fica criptografado no banco."><div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Nome ou razão social</Label>
              <Input value={value('contractor_name')} onChange={(event) => set('contractor_name', event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>CPF ou CNPJ</Label>
              <Input value={value('contractor_document')} onChange={(event) => set('contractor_document', event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>E-mail (onde você assina)</Label>
              <Input type="email" value={value('contractor_email')} onChange={(event) => set('contractor_email', event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>WhatsApp com DDD</Label>
              <Input value={value('contractor_phone')} onChange={(event) => set('contractor_phone', event.target.value)} placeholder="11999999999" />
            </div>
            <div className="space-y-1.5">
              <Label>RG (opcional)</Label>
              <Input value={value('contractor_rg')} onChange={(event) => set('contractor_rg', event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>CPF (se acima for CNPJ)</Label>
              <Input value={value('contractor_cpf')} onChange={(event) => set('contractor_cpf', event.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Endereço comercial (aparece no contrato)</Label>
              <Input value={value('contractor_address')} onChange={(event) => set('contractor_address', event.target.value)} />
            </div>
          </div>
        </div></SettingsBlock>

        <SettingsBlock title="Envios"><div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Remetente dos e-mails</Label>
            {state.senders.length === 0 ? (
              <p className="rounded-2xl bg-field p-4 text-sm text-foreground">
                Nenhum remetente cadastrado. Cadastre em Campanhas › E-mail › Remetentes para o CRM mandar o link do formulário e as boas-vindas por e-mail. Os links de assinatura a própria Autentique envia.
              </p>
            ) : (
              <AppSelect value={value('email_sender_id') ?? ''} onChange={(next) => set('email_sender_id', next || null)}>
                <option value="">Primeiro remetente cadastrado</option>
                {state.senders.map((sender) => (
                  <option key={sender.id} value={sender.id}>
                    {sender.name} ({sender.from_email})
                  </option>
                ))}
              </AppSelect>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Link do app para Android (no e-mail de boas-vindas)</Label>
            <Input value={value('app_download_url')} onChange={(event) => set('app_download_url', event.target.value)} placeholder={state.default_app_url} />
          </div>
        </div></SettingsBlock>

        <SettingsBlock
          title="Modelos de negociação"
          description="Você escolhe um deles ao mover o lead para a venda. Todos usam o texto do contrato abaixo, a não ser que o modelo tenha um texto próprio."
        ><div className="space-y-4">
          <ContractModels mainText={value('contract_template')} />
        </div></SettingsBlock>

        <SettingsBlock title="Texto do contrato" description="Cole o seu contrato e use as variáveis abaixo onde entram os dados. Linhas começando com # viram títulos, e com - viram cláusulas numeradas."><div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Título do documento</Label>
            <Input value={value('contract_title')} onChange={(event) => set('contract_title', event.target.value)} />
          </div>
          <Textarea
            value={value('contract_template')}
            onChange={(event) => set('contract_template', event.target.value)}
            className="min-h-[360px] font-mono text-xs leading-relaxed"
          />
          <div className="flex flex-wrap gap-1.5">
            {state.variables.map((variable) => (
              <button
                key={variable.key}
                type="button"
                title={variable.label}
                onClick={() => copy(`{{${variable.key}}}`)}
                className="rounded-full bg-field px-3 py-1.5 font-mono text-xs text-foreground transition-colors hover:bg-field-focus"
              >
                {`{{${variable.key}}}`}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Clique numa variável para copiar. Passe o mouse para ver o que ela vira.</p>
          <div className="rounded-2xl bg-field p-4 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Cláusulas que só entram em alguns casos</p>
            <p className="mt-1">
              Coloque o texto entre uma linha <code>[se …]</code> e uma linha <code>[fim]</code>. Ele só aparece quando a condição foi escolhida na venda.
            </p>
            <ul className="mt-2 space-y-1">
              {state.conditions.map((condition) => (
                <li key={condition.key}>
                  <button type="button" onClick={() => copy(`[se ${condition.key}]\n\n[fim]`)} className="font-mono text-foreground hover:underline">
                    [se {condition.key}]
                  </button>{' '}
                  {condition.label}
                </li>
              ))}
            </ul>
          </div>
        </div></SettingsBlock>

        <div className="sticky bottom-0 z-10 -mx-2 flex flex-wrap gap-2 bg-card px-2 py-3">
          <Button onClick={() => void submit(false)} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Salvar
          </Button>
          <Button variant="outline" onClick={() => void submit(true)} disabled={busy}>
            Testar conexões
          </Button>
        </div>
      </div>
    </PluginScreen>
  );
}
