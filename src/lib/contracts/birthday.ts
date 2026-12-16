import type { SupabaseClient } from '@supabase/supabase-js';
import { pushToOwner, sendApprovedTemplate } from './notify';
import { loadPlugin } from './plugin';
import { todayIso } from './money';
import { formatDateBr } from './types';

/** Contact custom field, so the date shows and can be edited on the contact. */
export const BIRTH_DATE_FIELD = 'Data de nascimento';
export const BIRTHDAY_TEMPLATE = 'malybo_aniversario_v2';
/** Hours of the day (Brazil) when the greeting may go out. */
const FIRST_HOUR = 9;
const LAST_HOUR = 20;

async function findField(db: SupabaseClient, accountId: string): Promise<string | null> {
  const { data, error } = await db
    .from('custom_fields')
    .select('id')
    .eq('account_id', accountId)
    .ilike('field_name', BIRTH_DATE_FIELD)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`custom_fields: ${error.message}`);
  return data?.id ?? null;
}

/** Keeps the date typed on the contract form on the contact (31/12/1990). */
export async function saveBirthDate(
  db: SupabaseClient,
  input: { accountId: string; userId: string; contactId: string; birthDate: string },
): Promise<void> {
  let fieldId = await findField(db, input.accountId);
  if (!fieldId) {
    const { data, error } = await db
      .from('custom_fields')
      .insert({ account_id: input.accountId, user_id: input.userId, field_name: BIRTH_DATE_FIELD, field_type: 'text' })
      .select('id')
      .single();
    if (error) throw new Error(`custom_fields: ${error.message}`);
    fieldId = data.id as string;
  }
  const { error } = await db
    .from('contact_custom_values')
    .upsert(
      { contact_id: input.contactId, custom_field_id: fieldId, value: formatDateBr(input.birthDate) },
      { onConflict: 'contact_id,custom_field_id' },
    );
  if (error) throw new Error(`contact_custom_values: ${error.message}`);
}

/** Day/month to look for today. Who was born on 29/02 is greeted on 28/02 in common years. */
export function birthdayPrefixes(today: string): string[] {
  const [year, month, day] = today.split('-');
  const leap = new Date(Date.UTC(Number(year), 1, 29)).getUTCMonth() === 1;
  return [`${day}/${month}/`, ...(month === '02' && day === '28' && !leap ? ['29/02/'] : [])];
}

interface BirthdayContact {
  id: string;
  name: string | null;
  phone: string | null;
}

/** Greets today's birthdays once a year each, with the approved template (picture included). */
export async function sendBirthdays(db: SupabaseClient, now = new Date()): Promise<number> {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < FIRST_HOUR || hour >= LAST_HOUR) return 0;
  const today = todayIso(now);
  const { data: plugins, error } = await db.from('contract_plugins').select('account_id');
  if (error) throw new Error(`contract_plugins: ${error.message}`);
  let sent = 0;
  for (const { account_id: accountId } of plugins ?? []) {
    const fieldId = await findField(db, accountId);
    if (!fieldId) continue;
    for (const prefix of birthdayPrefixes(today)) {
      const { data: rows, error: rowsError } = await db
        .from('contact_custom_values')
        .select('contact:contacts!inner(id, name, phone, account_id)')
        .eq('custom_field_id', fieldId)
        .eq('contact.account_id', accountId)
        .like('value', `${prefix}%`)
        .limit(200);
      if (rowsError) throw new Error(`contact_custom_values: ${rowsError.message}`);
      for (const row of rows ?? []) {
        const contact = (Array.isArray(row.contact) ? row.contact[0] : row.contact) as BirthdayContact | null;
        if (!contact?.phone) continue;
        const firstName = contact.name?.trim().split(/\s+/)[0] || 'cliente';
        const result = await sendApprovedTemplate(db, accountId, contact.phone, contact.name ?? '', {
          template: BIRTHDAY_TEMPLATE,
          body: [firstName],
          // Asked right before sending: only the first run of the year gets it.
          claim: async () => {
            const { data: hits, error: claimError } = await db.rpc('hit_rate_limit', {
              p_key: `birthday:${contact.id}:${today.slice(0, 4)}`,
              p_window_seconds: 3 * 86_400,
            });
            if (claimError) throw new Error(claimError.message);
            return Number(hits) === 1;
          },
        });
        if (result === null) continue;
        if (result.ok) {
          sent++;
          continue;
        }
        console.error('[contracts/birthday]', contact.id, result.detail);
        const plugin = await loadPlugin(db, accountId);
        if (plugin) {
          await pushToOwner(db, plugin, {
            title: 'Mensagem de aniversário não enviada',
            body: `${contact.name ?? contact.phone}: ${result.detail}`,
            url: '/contacts',
          });
        }
      }
    }
  }
  return sent;
}
