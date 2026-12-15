import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag?: string;
};

type Keys = { publicKey: string; privateKey: string };
let cachedKeys: Keys | null = null;

/** VAPID keys live in app_secrets (service role only). */
export async function vapidKeys(db: SupabaseClient): Promise<Keys | null> {
  if (cachedKeys) return cachedKeys;
  const { data } = await db
    .from("app_secrets")
    .select("key, value")
    .in("key", ["vapid_public_key", "vapid_private_key"]);
  const map = new Map((data ?? []).map((row) => [row.key as string, row.value as string]));
  const publicKey = map.get("vapid_public_key");
  const privateKey = map.get("vapid_private_key");
  if (!publicKey || !privateKey) return null;
  cachedKeys = { publicKey, privateKey };
  return cachedKeys;
}

type SubRow = { id: string; endpoint: string; p256dh: string; auth: string };

/** Sends to every device of the account (or of one user); drops dead ones. */
export async function sendPush(
  db: SupabaseClient,
  target: { accountId: string; userId?: string },
  payload: PushPayload,
): Promise<{ sent: number; removed: number }> {
  const keys = await vapidKeys(db);
  if (!keys) return { sent: 0, removed: 0 };
  let query = db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("account_id", target.accountId);
  if (target.userId) query = query.eq("user_id", target.userId);
  const { data } = await query;
  const subs = (data ?? []) as SubRow[];

  let sent = 0;
  const dead: string[] = [];
  const alive: string[] = [];
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
          {
            vapidDetails: { subject: "https://crm.malybo.com.br", publicKey: keys.publicKey, privateKey: keys.privateKey },
            TTL: 60 * 60 * 24,
            urgency: "high",
          },
        );
        sent++;
        alive.push(sub.id);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) dead.push(sub.id);
        else console.error("[push] send failed:", status, (error as Error).message);
      }
    }),
  );
  if (dead.length) await db.from("push_subscriptions").delete().in("id", dead);
  if (alive.length) await db.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).in("id", alive);
  return { sent, removed: dead.length };
}
