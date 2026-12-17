import { NextResponse } from 'next/server';
import { toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { asaasPing, listAuthorizedInvoices, type AsaasEnv } from '@/lib/contracts/asaas';
import { autentiquePing } from '@/lib/contracts/autentique';
import { encryptText } from '@/lib/contracts/crypto';
import { asaasKey, autentiqueKey, loadPlugin, lockedContractor, pluginMissing, requireMaster, siteUrl, type ContractorData } from '@/lib/contracts/plugin';
import { INVOICE_TEMPLATE } from '@/lib/contracts/invoices';
import { todayIso } from '@/lib/contracts/money';
import { DEFAULT_CONTRACT_TEMPLATE, TEMPLATE_CONDITIONS, TEMPLATE_VARIABLES, templateProblem } from '@/lib/contracts/template';

function text(value: unknown, max = 300): string | undefined {
  return typeof value === 'string' ? value.trim().slice(0, max) : undefined;
}

/** Plugin settings for the master. Keys are never returned, only "saved". */
export async function GET() {
  try {
    const ctx = await requireMaster();
    const db = supabaseAdmin();
    const plugin = await loadPlugin(db, ctx.accountId);
    const { data: senders } = await db
      .from('email_sender_connections')
      .select('id, name, from_email')
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: true });
    const [{ data: invoiceTemplate }, { data: invoiceSends }] = await Promise.all([
      db
        .from('message_templates')
        .select('status')
        .eq('account_id', ctx.accountId)
        .eq('name', INVOICE_TEMPLATE.name)
        .eq('language', 'pt_BR')
        .limit(1)
        .maybeSingle(),
      db
        .from('contract_invoice_sends')
        .select('invoice_id, customer_name, invoice_number, value, status, detail, updated_at')
        .eq('account_id', ctx.accountId)
        .order('updated_at', { ascending: false })
        .limit(8),
    ]);
    return NextResponse.json({
      asaas_env: plugin?.asaas_env ?? 'sandbox',
      asaas_key_saved: !!plugin?.asaas_key_enc,
      autentique_key_saved: !!plugin?.autentique_key_enc,
      autentique_webhook_secret_saved: !!plugin?.autentique_webhook_secret_enc,
      autentique_sandbox: plugin?.autentique_sandbox ?? true,
      contractor_name: plugin?.contractor_name ?? '',
      contractor_email: plugin?.contractor_email ?? '',
      contractor_phone: plugin?.contractor_phone ?? '',
      contractor_document: plugin?.contractor_document ?? '',
      contractor_rg: plugin?.contractor_rg ?? '',
      contractor_cpf: plugin?.contractor_cpf ?? '',
      contractor_address: plugin?.contractor_address ?? '',
      email_sender_id: plugin?.email_sender_id ?? null,
      contract_title: plugin?.contract_title ?? 'Contrato de prestação de serviços',
      contract_template: plugin?.contract_template || DEFAULT_CONTRACT_TEMPLATE,
      app_download_url: plugin?.app_download_url ?? '',
      default_app_url: `${siteUrl()}/app/malybo-crm.apk`,
      webhook_url: `${siteUrl()}/api/contracts/autentique-webhook`,
      senders: senders ?? [],
      variables: TEMPLATE_VARIABLES,
      conditions: TEMPLATE_CONDITIONS,
      missing: pluginMissing(plugin),
      invoice_whatsapp_since: plugin?.invoice_whatsapp_since ?? null,
      invoice_template_status: invoiceTemplate?.status ?? null,
      invoice_template_text: INVOICE_TEMPLATE.body,
      invoice_sends: invoiceSends ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireMaster();
    const db = supabaseAdmin();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const update: Record<string, unknown> = { account_id: ctx.accountId, owner_user_id: ctx.userId };

    const asaasEnv = body.asaas_env === 'production' ? 'production' : body.asaas_env === 'sandbox' ? 'sandbox' : undefined;
    if (asaasEnv) update.asaas_env = asaasEnv;
    const newAsaasKey = text(body.asaas_key, 500);
    if (newAsaasKey) {
      try {
        await asaasPing((asaasEnv ?? 'sandbox') as AsaasEnv, newAsaasKey);
      } catch (error) {
        return NextResponse.json({ error: `O Asaas recusou a chave: ${error instanceof Error ? error.message : ''}. Confira se ela é do ambiente escolhido (teste ou produção).` }, { status: 400 });
      }
      update.asaas_key_enc = encryptText(newAsaasKey);
    }
    const newAutentiqueKey = text(body.autentique_key, 500);
    if (newAutentiqueKey) {
      try {
        await autentiquePing(newAutentiqueKey);
      } catch {
        return NextResponse.json({ error: 'A Autentique recusou a chave.' }, { status: 400 });
      }
      update.autentique_key_enc = encryptText(newAutentiqueKey);
    }
    const secret = text(body.autentique_webhook_secret, 500);
    if (secret) update.autentique_webhook_secret_enc = encryptText(secret);
    if (typeof body.autentique_sandbox === 'boolean') update.autentique_sandbox = body.autentique_sandbox;

    for (const field of ['contract_title', 'app_download_url'] as const) {
      const value = text(body[field]);
      if (value !== undefined) update[field] = value;
    }
    if (body.invoice_whatsapp === false) update.invoice_whatsapp_since = null;
    if (body.invoice_whatsapp === true) {
      const saved = await loadPlugin(db, ctx.accountId);
      const key = newAsaasKey || (saved ? asaasKey(saved) : null);
      const env = (asaasEnv ?? saved?.asaas_env ?? 'sandbox') as AsaasEnv;
      if (!key || env !== 'production') {
        return NextResponse.json({ error: 'Para enviar notas, conecte o Asaas em Produção.' }, { status: 400 });
      }
      try {
        await listAuthorizedInvoices(env, key, todayIso());
      } catch (error) {
        return NextResponse.json(
          { error: `O Asaas não deixou ler as notas fiscais: ${error instanceof Error ? error.message : ''}. Confira a permissão de notas fiscais da chave.` },
          { status: 400 },
        );
      }
      // Already on: keep the date, so nothing in between is skipped.
      update.invoice_whatsapp_since = saved?.invoice_whatsapp_since ?? todayIso();
    }
    const contractor: Partial<ContractorData> = {};
    for (const field of ['contractor_name', 'contractor_email', 'contractor_phone', 'contractor_document', 'contractor_rg', 'contractor_cpf', 'contractor_address'] as const) {
      const value = text(body[field]);
      if (value !== undefined) contractor[field] = field === 'contractor_email' ? value.toLowerCase() : value;
    }
    const template = text(body.contract_template, 40_000);
    const problem = template ? templateProblem(template) : null;
    if (problem) return NextResponse.json({ error: `Texto do contrato: ${problem}` }, { status: 400 });
    if (template !== undefined) update.contract_template = template === DEFAULT_CONTRACT_TEMPLATE ? '' : template;
    if (body.email_sender_id === null || typeof body.email_sender_id === 'string') {
      update.email_sender_id = body.email_sender_id || null;
    }
    if (contractor.contractor_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contractor.contractor_email)) {
      return NextResponse.json({ error: 'Seu e-mail de contratado é inválido.' }, { status: 400 });
    }
    if (Object.keys(contractor).length) {
      const saved = await loadPlugin(db, ctx.accountId);
      Object.assign(
        update,
        lockedContractor({
          contractor_name: saved?.contractor_name ?? '',
          contractor_email: saved?.contractor_email ?? '',
          contractor_phone: saved?.contractor_phone ?? '',
          contractor_document: saved?.contractor_document ?? '',
          contractor_rg: saved?.contractor_rg ?? '',
          contractor_cpf: saved?.contractor_cpf ?? '',
          contractor_address: saved?.contractor_address ?? '',
          ...contractor,
        }),
      );
    }

    const { error } = await db.from('contract_plugins').upsert(update, { onConflict: 'account_id' });
    if (error) throw new Error(error.message);
    const plugin = await loadPlugin(db, ctx.accountId);
    // Re-check stored keys only when asked (avoids extra calls on each save).
    if (body.test === true && plugin) {
      const results: string[] = [];
      try {
        const key = asaasKey(plugin);
        if (key) await asaasPing(plugin.asaas_env, key);
        results.push(key ? 'Asaas ok' : 'Asaas sem chave');
      } catch {
        results.push('Asaas falhou');
      }
      try {
        const key = autentiqueKey(plugin);
        if (key) await autentiquePing(key);
        results.push(key ? 'Autentique ok' : 'Autentique sem chave');
      } catch {
        results.push('Autentique falhou');
      }
      return NextResponse.json({ ok: true, test: results.join(' · '), missing: pluginMissing(plugin) });
    }
    return NextResponse.json({ ok: true, missing: pluginMissing(plugin) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
