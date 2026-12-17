import { NextResponse } from 'next/server';
import { ForbiddenError, toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/auth/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { decrypt } from '@/lib/whatsapp/encryption';
import { registerPhoneNumber } from '@/lib/whatsapp/meta-api';
import {
  costByAutomation,
  fetchMessagingLimit,
  fetchNumberInfo,
  fetchPricing,
  limitOfTier,
  sumPricing,
  type PricingCategory,
  type UsageRow,
} from '@/lib/whatsapp/usage';

export const maxDuration = 60;

const DEFAULT_DAYS = 90;

async function requireOwner() {
  const admin = await requirePlatformAdmin();
  if (admin.role !== 'super_admin') throw new ForbiddenError('Disponível apenas para o usuário mestre');
}

function dateOf(value: string | null): Date | null {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

const reason = (result: PromiseRejectedResult) => (result.reason instanceof Error ? result.reason.message : 'erro');

/** Limit, spending and name status of every connected number. */
export async function GET(request: Request) {
  try {
    await requireOwner();
    const params = new URL(request.url).searchParams;
    const now = new Date();
    const asked = dateOf(params.get('to'));
    const to = asked && asked < now ? asked : now;
    const from = dateOf(params.get('from')) ?? new Date(to.getTime() - DEFAULT_DAYS * 86_400_000);
    if (from >= to) return NextResponse.json({ error: 'O período é inválido.' }, { status: 400 });

    const db = supabaseAdmin();
    const { data: configs, error } = await db
      .from('whatsapp_config')
      .select('account_id, phone_number_id, waba_id, access_token, coexistence, account:accounts(name)')
      .eq('status', 'connected')
      .order('connected_at', { ascending: true })
      .limit(50);
    if (error) throw new Error(error.message);

    const numbers = await Promise.all(
      (configs ?? []).map(async (config) => {
        const account = (Array.isArray(config.account) ? config.account[0] : config.account) as { name?: string } | null;
        const base = {
          account_id: config.account_id as string,
          account_name: account?.name ?? '',
          coexistence: config.coexistence === true,
        };
        let token: string;
        try {
          token = decrypt(config.access_token);
        } catch {
          return { ...base, error: 'A conexão do WhatsApp precisa ser refeita.' };
        }
        const [info, tier, pricing, usage, reached, templates] = await Promise.allSettled([
          fetchNumberInfo(config.phone_number_id, token),
          fetchMessagingLimit(config.phone_number_id, token),
          config.waba_id
            ? fetchPricing(config.waba_id, token, from, to)
            : Promise.reject(new Error('conta do WhatsApp não informada')),
          db.rpc('platform_whatsapp_usage', {
            p_account_id: config.account_id,
            p_from: from.toISOString(),
            p_to: to.toISOString(),
          }),
          db.rpc('platform_whatsapp_reached', { p_account_id: config.account_id }),
          db.from('message_templates').select('name, category').eq('account_id', config.account_id).limit(1000),
        ]);
        const warnings: string[] = [];
        if (info.status === 'rejected') warnings.push(`Número: ${reason(info)}`);
        if (tier.status === 'rejected') warnings.push(`Limite: ${reason(tier)}`);
        if (pricing.status === 'rejected') warnings.push(`Gasto: ${reason(pricing)}`);
        for (const result of [usage, reached, templates]) {
          if (result.status === 'rejected' || result.value.error) warnings.push('Parte da contagem do CRM não carregou.');
        }
        const number = info.status === 'fulfilled' ? info.value : {};
        const categories = pricing.status === 'fulfilled' ? sumPricing(pricing.value.points) : [];
        const limit = tier.status === 'fulfilled' ? limitOfTier(tier.value) : null;
        const rows = (usage.status === 'fulfilled' ? (usage.value.data ?? []) : []) as UsageRow[];
        const names = new Map(
          (templates.status === 'fulfilled' ? (templates.value.data ?? []) : []).map((item) => [
            item.name as string,
            String(item.category).toUpperCase() as PricingCategory,
          ]),
        );
        return {
          ...base,
          phone: number.display_phone_number ?? null,
          name: number.verified_name ?? null,
          name_status: number.name_status ?? null,
          new_name_status: number.new_name_status ?? null,
          quality: number.quality_rating ?? null,
          limit: limit === Infinity ? null : limit,
          unlimited: limit === Infinity,
          reached: reached.status === 'fulfilled' && !reached.value.error ? Number(reached.value.data ?? 0) : null,
          currency: pricing.status === 'fulfilled' ? pricing.value.currency : 'BRL',
          pricing_loaded: pricing.status === 'fulfilled',
          categories,
          automations: costByAutomation(rows, categories, names),
          warnings: [...new Set(warnings)],
        };
      }),
    );
    return NextResponse.json({ numbers, default_period: !dateOf(params.get('from')) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** Registers the number again, which is what makes an approved name show up. */
export async function POST(request: Request) {
  try {
    await requireOwner();
    const body = (await request.json().catch(() => ({}))) as { account_id?: unknown; pin?: unknown };
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (typeof body.account_id !== 'string' || !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: 'Digite o PIN de 6 números.' }, { status: 400 });
    }
    const db = supabaseAdmin();
    const { data: config, error } = await db
      .from('whatsapp_config')
      .select('phone_number_id, access_token, coexistence')
      .eq('account_id', body.account_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!config) return NextResponse.json({ error: 'WhatsApp não conectado.' }, { status: 404 });
    if (config.coexistence) {
      return NextResponse.json(
        { error: 'Este número também é usado no celular: troque o nome pelo aplicativo.' },
        { status: 400 },
      );
    }
    const accessToken = decrypt(config.access_token);
    try {
      const info = await fetchNumberInfo(config.phone_number_id, accessToken);
      if (info.name_status !== 'APPROVED') {
        return NextResponse.json(
          { error: 'A Meta ainda não aprovou o nome. Aplicar antes não tem efeito.' },
          { status: 409 },
        );
      }
      await registerPhoneNumber({ phoneNumberId: config.phone_number_id, accessToken, pin });
    } catch (failure) {
      return NextResponse.json(
        { error: `A Meta recusou: ${failure instanceof Error ? failure.message : 'erro'}` },
        { status: 502 },
      );
    }
    await db
      .from('whatsapp_config')
      .update({ registered_at: new Date().toISOString(), last_registration_error: null })
      .eq('account_id', body.account_id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
