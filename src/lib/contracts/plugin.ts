import type { SupabaseClient } from '@supabase/supabase-js';
import { ForbiddenError, getCurrentAccount, type AccountContext } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { canUseArea } from '@/lib/platform-areas';
import { decryptJson, decryptText, encryptJson } from './crypto';
import type { AsaasEnv } from './asaas';
import { DEFAULT_CONTRACT_TEMPLATE } from './template';

export interface ContractPluginRow {
  account_id: string;
  owner_user_id: string | null;
  asaas_env: AsaasEnv;
  asaas_key_enc: string | null;
  autentique_key_enc: string | null;
  autentique_webhook_secret_enc: string | null;
  autentique_sandbox: boolean;
  contractor_name: string;
  contractor_email: string;
  contractor_phone: string;
  contractor_document: string;
  /** Only inside contractor_enc. */
  contractor_rg?: string;
  contractor_cpf?: string;
  contractor_address?: string;
  contractor_enc: string | null;
  email_sender_id: string | null;
  contract_title: string;
  contract_template: string;
  app_download_url: string;
  /** YYYY-MM-DD; null = invoices are not sent by WhatsApp. */
  invoice_whatsapp_since: string | null;
}

export const PLUGIN_COLUMNS =
  'account_id, owner_user_id, asaas_env, asaas_key_enc, autentique_key_enc, autentique_webhook_secret_enc, autentique_sandbox, contractor_name, contractor_email, contractor_phone, contractor_document, contractor_enc, email_sender_id, contract_title, contract_template, app_download_url, invoice_whatsapp_since';

export async function isMasterUser(userId: string): Promise<boolean> {
  const { data } = await supabaseAdmin()
    .from('platform_admins')
    .select('role, active')
    .eq('user_id', userId)
    .maybeSingle();
  return !!data && data.active === true && data.role === 'super_admin';
}

/** Contract automation is master-only for now. */
export async function requireMaster(): Promise<AccountContext> {
  const ctx = await getCurrentAccount();
  if (!(await isMasterUser(ctx.userId))) throw new ForbiddenError('Disponível apenas para o usuário mestre');
  return ctx;
}

/**
 * Who follows the master flows: the owner, or a collaborator with that area,
 * who sees the owners' contracts without having an account of their own.
 */
export async function requireFlowsViewer(): Promise<{ accountIds: string[]; isMaster: boolean }> {
  const platformAdmin = await requirePlatformAdmin();
  if (platformAdmin.role === 'super_admin') {
    return { accountIds: [(await getCurrentAccount()).accountId], isMaster: true };
  }
  if (!canUseArea(platformAdmin, 'flows')) throw new ForbiddenError('Área não liberada para você.');
  const admin = supabaseAdmin();
  const { data: owners, error } = await admin
    .from('platform_admins')
    .select('user_id')
    .eq('role', 'super_admin')
    .eq('active', true);
  if (error) throw error;
  const { data: profiles, error: profilesError } = await admin
    .from('profiles')
    .select('account_id')
    .in('user_id', (owners ?? []).map((owner) => owner.user_id));
  if (profilesError) throw profilesError;
  const accountIds = (profiles ?? []).map((profile) => profile.account_id as string | null);
  return { accountIds: accountIds.filter((id): id is string => !!id), isMaster: false };
}

export async function loadPlugin(db: SupabaseClient, accountId: string): Promise<ContractPluginRow | null> {
  const { data, error } = await db.from('contract_plugins').select(PLUGIN_COLUMNS).eq('account_id', accountId).maybeSingle();
  if (error) throw new Error(`contract_plugins: ${error.message}`);
  const plugin = (data as ContractPluginRow | null) ?? null;
  if (!plugin) return null;
  if (plugin.contractor_enc) return { ...plugin, ...decryptJson<ContractorData>(plugin.contractor_enc) };
  // Saved before encryption existed: lock it now.
  if (plugin.contractor_name || plugin.contractor_email || plugin.contractor_phone || plugin.contractor_document) {
    const { error: lockError } = await db
      .from('contract_plugins')
      .update(lockedContractor(plugin))
      .eq('account_id', accountId)
      .is('contractor_enc', null);
    if (lockError) console.error('[contracts] could not encrypt contractor data:', lockError.message);
  }
  return plugin;
}

export type ContractorData = Pick<
  ContractPluginRow,
  | 'contractor_name'
  | 'contractor_email'
  | 'contractor_phone'
  | 'contractor_document'
  | 'contractor_rg'
  | 'contractor_cpf'
  | 'contractor_address'
>;

/** Columns to save: everything encrypted, the plain ones emptied. */
export function lockedContractor(data: ContractorData): ContractorData & { contractor_enc: string } {
  const { contractor_name, contractor_email, contractor_phone, contractor_document } = data;
  const { contractor_rg = '', contractor_cpf = '', contractor_address = '' } = data;
  return {
    contractor_enc: encryptJson({
      contractor_name,
      contractor_email,
      contractor_phone,
      contractor_document,
      contractor_rg,
      contractor_cpf,
      contractor_address,
    }),
    contractor_name: '',
    contractor_email: '',
    contractor_phone: '',
    contractor_document: '',
  };
}

export function pluginTemplate(plugin: ContractPluginRow): string {
  return plugin.contract_template.trim() || DEFAULT_CONTRACT_TEMPLATE;
}

export function asaasKey(plugin: ContractPluginRow): string | null {
  return plugin.asaas_key_enc ? decryptText(plugin.asaas_key_enc) : null;
}

export function autentiqueKey(plugin: ContractPluginRow): string | null {
  return plugin.autentique_key_enc ? decryptText(plugin.autentique_key_enc) : null;
}

export function webhookSecret(plugin: ContractPluginRow): string | null {
  return plugin.autentique_webhook_secret_enc ? decryptText(plugin.autentique_webhook_secret_enc) : null;
}

/** What still blocks starting a contract. Empty = ready. */
export function pluginMissing(plugin: ContractPluginRow | null): string[] {
  if (!plugin) return ['Configure os plugins Asaas e Autentique'];
  const missing: string[] = [];
  if (!plugin.asaas_key_enc) missing.push('chave do Asaas');
  if (!plugin.autentique_key_enc) missing.push('chave da Autentique');
  if (!plugin.contractor_name || !plugin.contractor_email) missing.push('seus dados de contratado');
  return missing;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://crm.malybo.com.br').replace(/\/$/, '');
}
