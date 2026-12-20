/** Reading of WhatsApp limits and costs. No server-only import: the panel uses the labels too. */
const API = 'https://graph.facebook.com/v21.0';

export type PricingCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION' | 'SERVICE';

export const PRICING_LABELS: Record<PricingCategory, string> = {
  MARKETING: 'Marketing',
  UTILITY: 'Utilidade',
  AUTHENTICATION: 'Autenticação',
  SERVICE: 'Atendimento, sem modelo',
};

export interface PricingPoint {
  pricing_category?: string;
  pricing_type?: string;
  volume?: number;
  cost?: number;
}

export interface CategoryCost {
  category: PricingCategory;
  volume: number;
  /** Null when Meta does not tell the cost of this account. */
  cost: number | null;
}

export interface UsageRow {
  automated: boolean;
  template_name: string | null;
  total: number;
}

export interface AutomationCost {
  name: string;
  total: number;
  category: PricingCategory | null;
  each: number | null;
  cost: number | null;
}

/** People that can be reached per 24h. Infinity = no limit; null = not told. */
export function limitOfTier(tier: unknown): number | null {
  if (typeof tier !== 'string') return null;
  if (/UNLIMITED/i.test(tier)) return Infinity;
  const match = /^TIER_(\d+)(K?)$/i.exec(tier);
  return match ? Number(match[1]) * (match[2] ? 1000 : 1) : null;
}

/** MARKETING_LITE and AUTHENTICATION_INTERNATIONAL belong to their main category. */
function categoryOf(raw: string | undefined): PricingCategory {
  const name = (raw ?? '').toUpperCase();
  if (name.startsWith('MARKETING')) return 'MARKETING';
  if (name.startsWith('AUTHENTICATION')) return 'AUTHENTICATION';
  return name === 'UTILITY' ? 'UTILITY' : 'SERVICE';
}

export function sumPricing(points: PricingPoint[]): CategoryCost[] {
  const totals = new Map<PricingCategory, CategoryCost>();
  for (const point of points) {
    const category = categoryOf(point.pricing_category);
    const current = totals.get(category) ?? { category, volume: 0, cost: null };
    current.volume += Number(point.volume) || 0;
    if (typeof point.cost === 'number') current.cost = (current.cost ?? 0) + point.cost;
    totals.set(category, current);
  }
  return [...totals.values()].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.volume - a.volume);
}

/**
 * Meta charges by category, not by automation: each automation is worth what
 * its messages cost on average in their category in the same period.
 */
export function costByAutomation(
  rows: UsageRow[],
  categories: CategoryCost[],
  templates: Map<string, PricingCategory>,
): AutomationCost[] {
  const each = new Map(
    categories.filter((item) => item.volume > 0 && item.cost !== null).map((item) => [item.category, item.cost! / item.volume]),
  );
  return rows
    .filter((row) => row.automated && row.total > 0)
    .map((row) => {
      const category = row.template_name ? (templates.get(row.template_name) ?? null) : 'SERVICE';
      const price = category ? (each.get(category) ?? null) : null;
      return {
        name: row.template_name ? automationLabel(row.template_name) : 'Respostas e fluxos, sem modelo',
        total: Number(row.total),
        category,
        each: price,
        cost: price === null ? null : price * Number(row.total),
      };
    })
    .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.total - a.total);
}

const LABELS: Record<string, string> = {
  malybo_formulario: 'Link do formulário',
  malybo_formulario_lembrete: 'Lembrete do formulário',
  malybo_contrato: 'Contrato para assinar',
  malybo_contrato_lembrete: 'Lembrete de assinatura',
  malybo_contrato_contratado: 'Contrato para a Malybo assinar',
  malybo_boas_vindas: 'Boas-vindas',
  malybo_acesso_cliente: 'Acesso do cliente',
  malybo_nota_fiscal: 'Nota fiscal',
  malybo_aniversario: 'Aniversário',
  malybo_natal: 'Natal',
  malybo_ano_novo: 'Ano Novo',
  malybo_pascoa: 'Páscoa',
  malybo_pagamento_lembrete: 'Lembrete de pagamento',
  malybo_pagamento_atrasado: 'Pagamento atrasado',
  malybo_pagamento_confirmado: 'Pagamento confirmado',
};

export function automationLabel(template: string): string {
  const base = template.replace(/_v\d+$/, '');
  if (LABELS[base]) return LABELS[base];
  const text = base.replace(/^malybo_/, '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

async function read<T>(path: string, params: Record<string, string>, accessToken: string): Promise<T> {
  const response = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? `Erro da Meta: ${response.status}`);
  return data;
}

export interface NumberInfo {
  display_phone_number?: string;
  verified_name?: string;
  name_status?: string;
  new_name_status?: string;
  quality_rating?: string;
}

export function fetchNumberInfo(phoneNumberId: string, accessToken: string): Promise<NumberInfo> {
  return read(phoneNumberId, { fields: 'display_phone_number,verified_name,name_status,new_name_status,quality_rating' }, accessToken);
}

/** Alone on purpose: an account without this field must not hide the rest. */
export async function fetchMessagingLimit(phoneNumberId: string, accessToken: string): Promise<string | null> {
  const field = 'whatsapp_business_manager_messaging_limit';
  const data = await read<Record<string, string | undefined>>(phoneNumberId, { fields: field }, accessToken);
  return data[field] ?? null;
}

export async function fetchPricing(
  wabaId: string,
  accessToken: string,
  from: Date,
  to: Date,
): Promise<{ currency: string; points: PricingPoint[] }> {
  const unix = (date: Date) => Math.floor(date.getTime() / 1000);
  const data = await read<{
    currency?: string;
    pricing_analytics?: { data?: { data_points?: PricingPoint[] }[] };
  }>(
    wabaId,
    {
      fields: `currency,pricing_analytics.start(${unix(from)}).end(${unix(to)}).granularity(DAILY).metric_types(["COST","VOLUME"]).dimensions(["PRICING_CATEGORY","PRICING_TYPE"])`,
    },
    accessToken,
  );
  return {
    currency: data.currency ?? 'BRL',
    points: (data.pricing_analytics?.data ?? []).flatMap((item) => item.data_points ?? []),
  };
}
