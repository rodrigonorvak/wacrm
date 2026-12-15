import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { verifyHmacHex } from '@/lib/contracts/crypto';
import { syncContract } from '@/lib/contracts/engine';
import { loadPlugin, webhookSecret } from '@/lib/contracts/plugin';

export const maxDuration = 60;

function documentIdFrom(payload: unknown): string | null {
  const data = (payload as { event?: { data?: Record<string, unknown> } })?.event?.data;
  if (!data) return null;
  if (data.object === 'document' && typeof data.id === 'string') return data.id;
  const doc = data.document;
  if (typeof doc === 'string') return doc;
  if (doc && typeof doc === 'object' && typeof (doc as { id?: unknown }).id === 'string') return (doc as { id: string }).id;
  return null;
}

/**
 * Autentique → us. We never trust the payload's status: it only tells
 * us which document changed, then syncContract asks the API itself.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 512 * 1024) return NextResponse.json({ error: 'too large' }, { status: 413 });
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const documentId = documentIdFrom(payload);
  if (!documentId) return NextResponse.json({ ok: true });
  const db = supabaseAdmin();
  const { data: contract } = await db.from('contracts').select('id, account_id').eq('autentique_document_id', documentId).maybeSingle();
  if (!contract) return NextResponse.json({ ok: true });
  const plugin = await loadPlugin(db, contract.account_id);
  const secret = plugin ? webhookSecret(plugin) : null;
  if (secret && !verifyHmacHex(secret, raw, request.headers.get('x-autentique-signature'))) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }
  try {
    await syncContract(db, contract.id);
  } catch (error) {
    console.error('[contracts/webhook] sync failed:', error instanceof Error ? error.message : error);
  }
  return NextResponse.json({ ok: true });
}
