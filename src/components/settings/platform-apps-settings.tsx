'use client';

// Settings → Apps (somente super admin da plataforma).
// Cadastra o app Meta usado no Cadastro Incorporado do WhatsApp.
// Segredos nunca voltam do servidor: só se informa se estão salvos.

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, MoreHorizontal, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { META_API_VERSIONS } from '@/lib/meta-api-versions';
import { SettingsPanelHead } from './settings-panel-head';
import { SettingsBlock } from './settings-row';
import { DataDeletionRequests } from './data-deletion-requests';
import { confirmAction } from "@/components/ui/confirm-dialog";
import { AppSelect } from "@/components/ui/app-select";

interface MetaApp {
  id: string;
  name: string;
  description: string | null;
  app_id: string;
  api_version: string;
  config_id: string | null;
  ads_config_id: string | null;
  ads_manage_config_id: string | null;
  instagram_config_id: string | null;
  redirect_uri: string | null;
  instagram_app_id: string | null;
  webhook_verify_token: string | null;
  active: boolean;
  has_app_secret: boolean;
  has_system_token: boolean;
}

interface FormState {
  name: string;
  description: string;
  app_id: string;
  api_version: string;
  config_id: string;
  ads_config_id: string;
  ads_manage_config_id: string;
  instagram_config_id: string;
  redirect_uri: string;
  instagram_app_id: string;
  webhook_verify_token: string;
  app_secret: string;
  system_token: string;
}

const emptyForm = (origin: string): FormState => ({
  name: '',
  description: '',
  app_id: '',
  api_version: META_API_VERSIONS[0],
  config_id: '',
  ads_config_id: '',
  ads_manage_config_id: '',
  instagram_config_id: '',
  redirect_uri: origin,
  instagram_app_id: '',
  webhook_verify_token: '',
  app_secret: '',
  system_token: '',
});

export function PlatformAppsSettings() {
  const [apps, setApps] = useState<MetaApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<MetaApp | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm(''));
  const [saving, setSaving] = useState(false);

  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform-admin/apps', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const json = await res.json();
      setApps(json.apps ?? []);
    } catch {
      toast.error('Não foi possível carregar os apps');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openNew = () => {
    setForm(emptyForm(origin));
    setEditing('new');
  };

  const openEdit = (app: MetaApp) => {
    setForm({
      name: app.name,
      description: app.description ?? '',
      app_id: app.app_id,
      api_version: app.api_version,
      config_id: app.config_id ?? '',
      ads_config_id: app.ads_config_id ?? '',
      ads_manage_config_id: app.ads_manage_config_id ?? '',
      instagram_config_id: app.instagram_config_id ?? '',
      redirect_uri: app.redirect_uri ?? '',
      instagram_app_id: app.instagram_app_id ?? '',
      webhook_verify_token: app.webhook_verify_token ?? '',
      app_secret: '',
      system_token: '',
    });
    setEditing(app);
  };

  const set = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    if (!form.name.trim() || !form.app_id.trim()) {
      toast.error('Informe o nome e o App ID');
      return;
    }
    setSaving(true);
    try {
      const isNew = editing === 'new';
      const res = await fetch(
        isNew ? '/api/platform-admin/apps' : `/api/platform-admin/apps/${(editing as MetaApp).id}`,
        {
          method: isNew ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Falha ao salvar');
      toast.success(isNew ? 'App adicionado' : 'App atualizado');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao salvar');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (app: MetaApp) => {
    const res = await fetch(`/api/platform-admin/apps/${app.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !app.active }),
    });
    if (!res.ok) return toast.error('Falha ao atualizar');
    await load();
  };

  const remove = async (app: MetaApp) => {
    if (!await confirmAction(`Remover o app "${app.name}"?`)) return;
    const res = await fetch(`/api/platform-admin/apps/${app.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Falha ao remover');
    toast.success('App removido');
    await load();
  };

  return (
    <div>
      <SettingsPanelHead
        title="Apps"
        description="O app da Meta que liga o WhatsApp, o Instagram e os anúncios de todas as contas."
        action={
          <Button onClick={openNew}>
            <Plus className="size-4" />
            Adicionar app
          </Button>
        }
      />
      <div className="space-y-10 max-lg:space-y-3">
        <DataDeletionRequests />
        <SettingsBlock>
          {loading ? (
            <div className="crm-skeleton h-16 rounded-2xl" aria-busy="true" />
          ) : apps.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum app cadastrado.</p>
          ) : (
            <ul className="-mx-3">
              {apps.map((app) => (
                <li key={app.id} className="flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-field/60">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium text-foreground">{app.name}</p>
                    <p className="text-sm text-muted-foreground wrap-anywhere">
                      {[
                        app.app_id,
                        app.api_version,
                        app.has_app_secret && app.has_system_token ? null : 'Faltam segredos',
                        app.description,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <Switch checked={app.active} onCheckedChange={() => void toggle(app)} aria-label={`${app.name} ativo`} />
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Opções de ${app.name}`}
                      className="flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-field hover:text-foreground"
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(app)}>Editar</DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => void remove(app)}>Excluir</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </SettingsBlock>
        <SettingsBlock title="Endereços para o app da Meta" description="Cole cada um no lugar indicado do app.">
          <dl className="space-y-4">
            {[
              ['Webhook do WhatsApp', '/api/whatsapp/webhook'],
              ['Webhook do Instagram', '/api/instagram/webhook'],
              ['Redirecionamento do login do Instagram', '/api/integrations/instagram/callback'],
              ['Desautorizar', '/api/meta/deauthorize'],
              ['Exclusão de dados', '/api/meta/data-deletion'],
              ['Política de Privacidade', '/politica-de-privacidade'],
              ['Termos de Serviço', '/politica-de-servico'],
            ].map(([label, path]) => (
              <div key={path}>
                <dt className="mb-1.5 text-sm text-muted-foreground">{label}</dt>
                <dd className="rounded-2xl bg-field px-4 py-3 font-mono text-sm text-foreground wrap-anywhere">{origin}{path}</dd>
              </div>
            ))}
          </dl>
        </SettingsBlock>
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Novo app' : 'Editar app'}</DialogTitle>
            <DialogDescription>
              Segredos em branco mantêm o que já está salvo.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Nome">
              <Input value={form.name} onChange={set('name')} placeholder="Meu app WhatsApp" />
            </Field>
            <Field label="App ID">
              <Input value={form.app_id} onChange={set('app_id')} inputMode="numeric" />
            </Field>
            <Field label="Versão da API">
              <AppSelect
                value={form.api_version}
                onChange={(next) => setForm((f) => ({ ...f, api_version: next }))}
              >
                {META_API_VERSIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </AppSelect>
            </Field>
            <Field label="Config ID (Cadastro Incorporado)">
              <Input value={form.config_id} onChange={set('config_id')} inputMode="numeric" />
            </Field>
            <Field label="Config ID de anúncios (Meta Ads)" className="sm:col-span-2">
              <Input value={form.ads_config_id} onChange={set('ads_config_id')} inputMode="numeric" />
            </Field>
            <Field label="Config ID de gestão de anúncios (só a Central)" className="sm:col-span-2">
              <Input value={form.ads_manage_config_id} onChange={set('ads_manage_config_id')} inputMode="numeric" />
            </Field>
            <Field label="Config ID do Instagram" className="sm:col-span-2">
              <Input value={form.instagram_config_id} onChange={set('instagram_config_id')} inputMode="numeric" />
            </Field>
            <Field label="App Secret" className="sm:col-span-2">
              <Input
                type="password"
                autoComplete="off"
                value={form.app_secret}
                onChange={set('app_secret')}
                placeholder={editing !== 'new' && (editing as MetaApp)?.has_app_secret ? '•••••• (salvo)' : ''}
              />
            </Field>
            <Field label="Token permanente (usuário do sistema)" className="sm:col-span-2">
              <Input
                type="password"
                autoComplete="off"
                value={form.system_token}
                onChange={set('system_token')}
                placeholder={editing !== 'new' && (editing as MetaApp)?.has_system_token ? '•••••• (salvo)' : ''}
              />
            </Field>
            <Field label="Verify token do webhook" className="sm:col-span-2">
              <Input value={form.webhook_verify_token} onChange={set('webhook_verify_token')} />
            </Field>
            <Field label="Redirect URI" className="sm:col-span-2">
              <Input value={form.redirect_uri} onChange={set('redirect_uri')} />
            </Field>
            <Field label="Instagram App ID (opcional)">
              <Input value={form.instagram_app_id} onChange={set('instagram_app_id')} />
            </Field>
            <Field label="Descrição">
              <Input value={form.description} onChange={set('description')} />
            </Field>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <Label className="mb-2 block">{label}</Label>
      {children}
    </div>
  );
}
