import { createHash } from 'node:crypto';

export const META_CAPI_VERSION = 'v25.0';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashEmail(email: string | null): string | undefined {
  const normalized = email?.trim().toLowerCase();
  return normalized ? sha256(normalized) : undefined;
}

export function hashPhone(phone: string | null): string | undefined {
  const normalized = phone?.replace(/\D/g, '');
  return normalized ? sha256(normalized) : undefined;
}

export type MetaDestination = { datasetId: string; accessToken: string; apiVersion: string };

/** Sends one event to the Conversions API; throws with Meta's own message. */
export async function postMetaEvent(
  destination: MetaDestination,
  payload: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(
    `https://graph.facebook.com/${destination.apiVersion}/${destination.datasetId}/events?access_token=${encodeURIComponent(destination.accessToken)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: [payload] }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const detail = (body.error as { message?: unknown } | undefined)?.message;
    throw new Error(
      typeof detail === 'string'
        ? `Meta API returned ${response.status}: ${detail}`
        : `Meta API returned ${response.status}`,
    );
  }
  return body;
}

/**
 * WhatsApp ad events need a dataset linked to the WhatsApp account (WABA) and
 * a token with whatsapp_business_manage_events. When set in the environment,
 * they serve only leads of that same WABA, never another customer's.
 */
export function ctwaDestinationFromEnv(wabaId: string | null | undefined): MetaDestination | null {
  const datasetId = process.env.META_CTWA_DATASET_ID?.trim();
  const accessToken = process.env.META_CTWA_ACCESS_TOKEN?.trim();
  const allowedWaba = process.env.META_CTWA_WABA_ID?.trim();
  if (!datasetId || !accessToken || !allowedWaba || !wabaId || wabaId !== allowedWaba) return null;
  return { datasetId, accessToken, apiVersion: META_CAPI_VERSION };
}
