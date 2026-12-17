import type { SupabaseClient } from '@supabase/supabase-js';
import { isClosedStage, isContractActive, type ContractPeriod } from './active';
import { todayIso } from './money';
import { pushToOwner, sendApprovedTemplate } from './notify';
import { loadPlugin } from './plugin';

/** Hours of the day (Brazil) when the greeting may go out. */
const FIRST_HOUR = 9;
const LAST_HOUR = 20;
/** Per run (every 10 min), so the route ends in time; the next run continues. */
const MAX_PER_RUN = 25;

/** Easter Sunday (Gregorian calendar, Meeus algorithm). */
export function easterDate(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

export interface Season {
  key: string;
  label: string;
  template: string;
}

export function seasonOf(today: string): Season | null {
  if (today.endsWith('-12-25')) return { key: 'natal', label: 'Natal', template: 'malybo_natal' };
  if (today.endsWith('-01-01')) return { key: 'ano_novo', label: 'Ano Novo', template: 'malybo_ano_novo' };
  if (today === easterDate(Number(today.slice(0, 4)))) return { key: 'pascoa', label: 'Páscoa', template: 'malybo_pascoa' };
  return null;
}

interface SeasonalRow extends ContractPeriod {
  contact: { id: string; name: string | null; phone: string | null } | null;
  deal: { stage: { name: string | null; stage_type: string | null; contract_automation: boolean | null } | null } | null;
}

/** Christmas, New Year and Easter: once each, only to who has the green light in the closed column. */
export async function sendSeasonalGreetings(db: SupabaseClient, now = new Date()): Promise<number> {
  const today = todayIso(now);
  const season = seasonOf(today);
  if (!season) return 0;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return 0;
  const { data: plugins, error } = await db.from('contract_plugins').select('account_id');
  if (error) throw new Error(`contract_plugins: ${error.message}`);
  let sent = 0;
  let attempts = 0;
  for (const { account_id: accountId } of plugins ?? []) {
    const { data: rows, error: rowsError } = await db
      .from('contracts')
      .select(
        'status, terms, client_signed_at, contractor_signed_at, contact:contacts(id, name, phone), deal:deals(stage:pipeline_stages(name, stage_type, contract_automation))',
      )
      .eq('account_id', accountId)
      .neq('status', 'canceled')
      .not('client_signed_at', 'is', null)
      .not('contractor_signed_at', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (rowsError) throw new Error(`contracts: ${rowsError.message}`);
    const failures: string[] = [];
    const seen = new Set<string>();
    for (const row of (rows ?? []) as unknown as SeasonalRow[]) {
      if (attempts >= MAX_PER_RUN) break;
      const { contact } = row;
      if (!contact?.phone || seen.has(contact.id)) continue;
      if (!isContractActive(row, today) || !isClosedStage(row.deal?.stage)) continue;
      seen.add(contact.id);
      const firstName = contact.name?.trim().split(/\s+/)[0] || 'cliente';
      const result = await sendApprovedTemplate(db, accountId, contact.phone, contact.name ?? '', {
        template: season.template,
        body: [firstName],
        // Asked right before sending: only the first run of the day gets it.
        claim: async () => {
          const { data: hits, error: claimError } = await db.rpc('hit_rate_limit', {
            p_key: `seasonal:${season.key}:${contact.id}:${today.slice(0, 4)}`,
            p_window_seconds: 3 * 86_400,
          });
          if (claimError) throw new Error(claimError.message);
          return Number(hits) === 1;
        },
      });
      if (result === null) continue;
      attempts++;
      if (result.ok) {
        sent++;
        continue;
      }
      console.error('[contracts/seasonal]', contact.id, result.detail);
      failures.push(`${contact.name ?? contact.phone}: ${result.detail}`);
    }
    if (failures.length) {
      const plugin = await loadPlugin(db, accountId);
      if (plugin) {
        await pushToOwner(db, plugin, {
          title: `${season.label}: ${failures.length} ${failures.length === 1 ? 'mensagem não enviada' : 'mensagens não enviadas'}`,
          body: failures[0],
          url: '/pipelines',
        });
      }
    }
  }
  return sent;
}
