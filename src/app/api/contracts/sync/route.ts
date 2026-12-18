import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { remindUnsignedContracts, retryFailedWhatsApp, syncContract } from '@/lib/contracts/engine';
import { sendBirthdays } from '@/lib/contracts/birthday';
import { sendSeasonalGreetings } from '@/lib/contracts/seasonal';
import { sendInvoices } from '@/lib/contracts/invoices';
import { loadPlugin } from '@/lib/contracts/plugin';
import { refreshWaitingTemplates } from '@/lib/whatsapp/template-status-sync';

export const maxDuration = 60;

/** pg_cron every 10 min: safety net when the webhook is missing. Idempotent. */
export async function GET() {
  const db = supabaseAdmin();
  // Contractor data saved before encryption existed gets locked here.
  const { data: unlocked } = await db.from('contract_plugins').select('account_id').is('contractor_enc', null).limit(20);
  for (const row of unlocked ?? []) {
    await loadPlugin(db, row.account_id).catch((error) =>
      console.error('[contracts/sync] plugin:', error instanceof Error ? error.message : error),
    );
  }
  // A run cut short would stay "in progress" forever: hand it back to the
  // master for a manual retry (never automatic, to avoid duplicate charges).
  const { error: staleError } = await db
    .from('contracts')
    .update({ status: 'failed', last_error: 'A etapa foi interrompida. Confira no Asaas/Autentique e tente de novo.' })
    .in('status', ['sending_to_sign', 'finalizing'])
    .lt('updated_at', new Date(Date.now() - 10 * 60_000).toISOString());
  if (staleError) {
    console.error('[contracts/sync] stale check failed:', staleError.message);
    return NextResponse.json({ error: 'sync failed' }, { status: 500 });
  }
  const { data } = await db
    .from('contracts')
    .select('id')
    .eq('status', 'awaiting_signatures')
    .order('updated_at', { ascending: true })
    .limit(20);
  let checked = 0;
  for (const row of data ?? []) {
    try {
      await syncContract(db, row.id);
      checked++;
    } catch (error) {
      console.error('[contracts/sync]', row.id, error instanceof Error ? error.message : error);
    }
  }
  // Before the sends below, which only use templates marked as approved.
  let templates = 0;
  try {
    templates = await refreshWaitingTemplates(db);
  } catch (error) {
    console.error('[contracts/sync] templates:', error instanceof Error ? error.message : error);
  }
  let resent = 0;
  try {
    resent = await retryFailedWhatsApp(db);
  } catch (error) {
    console.error('[contracts/sync] retry:', error instanceof Error ? error.message : error);
  }
  let reminded = 0;
  try {
    reminded = await remindUnsignedContracts(db);
  } catch (error) {
    console.error('[contracts/sync] reminders:', error instanceof Error ? error.message : error);
  }
  let birthdays = 0;
  try {
    birthdays = await sendBirthdays(db);
  } catch (error) {
    console.error('[contracts/sync] birthdays:', error instanceof Error ? error.message : error);
  }
  let seasonal = 0;
  try {
    seasonal = await sendSeasonalGreetings(db);
  } catch (error) {
    console.error('[contracts/sync] seasonal:', error instanceof Error ? error.message : error);
  }
  let invoices = 0;
  try {
    invoices = await sendInvoices(db);
  } catch (error) {
    console.error('[contracts/sync] invoices:', error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ checked, templates, resent, reminded, birthdays, seasonal, invoices });
}
