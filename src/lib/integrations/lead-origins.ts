import type { SupabaseClient } from '@supabase/supabase-js';

export type LeadOriginInput = {
  accountId: string;
  contactId: string;
  dealId?: string | null;
  source: 'whatsapp_ad' | 'site_form' | 'meta_instant_form';
  ctwaClid?: string | null;
  wabaId?: string | null;
  phoneNumberId?: string | null;
  fbclid?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  pageUrl?: string | null;
  leadgenId?: string | null;
  adId?: string | null;
};

const clean = (value: string | null | undefined) => value?.trim() || null;

/** Meta's click id format: fb.1.<click time in ms>.<fbclid>. */
export function buildFbc(fbclid: string, clickedAt = Date.now()): string {
  return `fb.1.${clickedAt}.${fbclid}`;
}

/**
 * Keeps the ad identifier a lead arrived with. It only exists at that
 * moment (Meta never sends ctwa_clid again), so a failed write is tried
 * once more; it never throws, to not lose the message or the form answer.
 */
export async function recordLeadOrigin(db: SupabaseClient, input: LeadOriginInput): Promise<void> {
  const fbclid = clean(input.fbclid);
  const row = {
    account_id: input.accountId,
    contact_id: input.contactId,
    deal_id: input.dealId ?? null,
    source: input.source,
    ctwa_clid: clean(input.ctwaClid),
    waba_id: clean(input.wabaId),
    phone_number_id: clean(input.phoneNumberId),
    fbclid,
    fbc: clean(input.fbc) ?? (fbclid ? buildFbc(fbclid) : null),
    fbp: clean(input.fbp),
    client_ip: clean(input.clientIp),
    client_user_agent: clean(input.userAgent),
    page_url: clean(input.pageUrl),
    leadgen_id: clean(input.leadgenId),
    ad_id: clean(input.adId),
  };
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { error } = await db.from('lead_origins').insert(row);
      // 23505: the same click or lead delivered again by Meta.
      if (!error || error.code === '23505') return;
      console.error(`[lead-origins] ${input.source} not saved (attempt ${attempt}):`, error.message);
    } catch (error) {
      console.error(`[lead-origins] ${input.source} not saved (attempt ${attempt}):`, error);
    }
  }
}
