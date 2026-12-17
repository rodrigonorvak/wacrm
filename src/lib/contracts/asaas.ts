import type { BillingType, ClientData } from './types';

export type AsaasEnv = 'sandbox' | 'production';

const BASE: Record<AsaasEnv, string> = {
  sandbox: 'https://api-sandbox.asaas.com/v3',
  production: 'https://api.asaas.com/v3',
};

export class AsaasError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(env: AsaasEnv, apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${BASE[env]}${path}`, {
    method,
    headers: {
      access_token: apiKey,
      'Content-Type': 'application/json',
      'User-Agent': 'MalyboCRM/1.0',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const data = (await response.json().catch(() => ({}))) as {
    errors?: { code?: string; description?: string }[];
  } & T;
  if (!response.ok) {
    const description = data.errors?.map((error) => error.description).filter(Boolean).join('; ');
    throw new AsaasError(description || `Asaas respondeu ${response.status}`, response.status);
  }
  return data;
}

export interface AsaasInvoice {
  id: string;
  status: string;
  customer: string;
  number: string | null;
  value: number | null;
  effectiveDate: string | null;
  pdfUrl: string | null;
}

/** Invoices the city hall already authorized, issued from `since` (YYYY-MM-DD) on. */
export async function listAuthorizedInvoices(env: AsaasEnv, apiKey: string, since: string): Promise<AsaasInvoice[]> {
  const found: AsaasInvoice[] = [];
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({
      status: 'AUTHORIZED',
      'effectiveDate[Ge]': since,
      limit: '100',
      offset: String(page * 100),
    });
    const result = await call<{ data?: AsaasInvoice[]; hasMore?: boolean }>(env, apiKey, 'GET', `/invoices?${query}`);
    // Checked again here: an ignored filter must never send an old invoice.
    found.push(...(result.data ?? []).filter((item) => item.status === 'AUTHORIZED' && (item.effectiveDate ?? '') >= since));
    if (!result.hasMore) break;
  }
  return found;
}

export async function getCustomer(
  env: AsaasEnv,
  apiKey: string,
  id: string,
): Promise<{ name?: string | null; mobilePhone?: string | null; phone?: string | null }> {
  return call(env, apiKey, 'GET', `/customers/${encodeURIComponent(id)}`);
}

/** Cheap authenticated call used by "Testar conexão". */
export async function asaasPing(env: AsaasEnv, apiKey: string): Promise<void> {
  await call(env, apiKey, 'GET', '/customers?limit=1');
}

export async function createCustomer(
  env: AsaasEnv,
  apiKey: string,
  client: ClientData,
  externalReference: string,
): Promise<string> {
  const result = await call<{ id: string }>(env, apiKey, 'POST', '/customers', {
    name: client.name,
    cpfCnpj: client.document,
    email: client.email,
    mobilePhone: client.phone.replace(/^55(?=\d{10,11}$)/, ''),
    address: client.address,
    addressNumber: client.address_number,
    complement: client.complement || undefined,
    province: client.province || undefined,
    postalCode: client.postal_code,
    externalReference,
    notificationDisabled: false,
  });
  return result.id;
}

interface AsaasNotification {
  id: string;
  event: string;
  scheduleOffset: number;
}

/**
 * WhatsApp reminder 5 days before each due date; no notice when a
 * charge's amount or data changes (PAYMENT_UPDATED off).
 */
export async function configureNotifications(env: AsaasEnv, apiKey: string, customerId: string): Promise<void> {
  const list = await call<{ data: AsaasNotification[] }>(env, apiKey, 'GET', `/customers/${customerId}/notifications`);
  const updates: Record<string, unknown>[] = [];
  const warnings = list.data.filter((item) => item.event === 'PAYMENT_DUEDATE_WARNING');
  const fiveDays = warnings.find((item) => item.scheduleOffset === 5) ?? warnings.find((item) => item.scheduleOffset !== 0) ?? warnings[0];
  if (fiveDays) {
    updates.push({ id: fiveDays.id, enabled: true, scheduleOffset: 5, whatsappEnabledForCustomer: true, emailEnabledForCustomer: true });
  }
  for (const item of list.data) {
    if (item.event === 'PAYMENT_UPDATED') updates.push({ id: item.id, enabled: false });
  }
  if (updates.length) {
    await call(env, apiKey, 'PUT', '/notifications/batch', { customer: customerId, notifications: updates });
  }
}

export async function createPayment(
  env: AsaasEnv,
  apiKey: string,
  input: { customer: string; billingType: BillingType; value: number; dueDate: string; description: string; externalReference: string },
): Promise<string> {
  const result = await call<{ id: string }>(env, apiKey, 'POST', '/payments', input);
  return result.id;
}

export async function createSubscription(
  env: AsaasEnv,
  apiKey: string,
  input: { customer: string; billingType: BillingType; value: number; nextDueDate: string; maxPayments: number | null; description: string; externalReference: string },
): Promise<string> {
  const result = await call<{ id: string }>(env, apiKey, 'POST', '/subscriptions', {
    customer: input.customer,
    billingType: input.billingType,
    value: input.value,
    nextDueDate: input.nextDueDate,
    cycle: 'MONTHLY',
    ...(input.maxPayments ? { maxPayments: input.maxPayments } : {}),
    description: input.description,
    externalReference: input.externalReference,
  });
  return result.id;
}

/** New monthly value, also for charges already issued and not yet due. */
export async function updateSubscriptionValue(env: AsaasEnv, apiKey: string, id: string, value: number): Promise<void> {
  await call(env, apiKey, 'PUT', `/subscriptions/${encodeURIComponent(id)}`, { value, updatePendingPayments: true });
}
