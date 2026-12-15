"use client";

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** True inside the installed Android app (or an installed web app). */
export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    document.referrer.startsWith("android-app://") ||
    sessionStorage.getItem("crm:in-app") === "1"
  );
}

export function rememberInstalledApp() {
  if (typeof window === "undefined") return;
  if (document.referrer.startsWith("android-app://")) sessionStorage.setItem("crm:in-app", "1");
}

export async function registerWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON();
  await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
}

/** Keeps this device registered (no prompt). */
export async function syncSubscription(registration: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  if (Notification.permission !== "granted") return null;
  let sub = await registration.pushManager.getSubscription();
  if (!sub) {
    const response = await fetch("/api/push/key");
    if (!response.ok) return null;
    const { publicKey } = (await response.json()) as { publicKey: string };
    sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  await save(sub);
  return sub;
}

/** Asks permission (if needed) and registers this device. */
export async function enablePush(): Promise<"granted" | "denied" | "default"> {
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return permission;
  const registration = await registerWorker();
  await navigator.serviceWorker.ready;
  await syncSubscription(registration);
  return "granted";
}

export async function disablePush() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const sub = await registration?.pushManager.getSubscription();
  if (!sub) return;
  await fetch("/api/push/subscribe", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  });
  await sub.unsubscribe();
}

export async function isSubscribed(): Promise<boolean> {
  if (!pushSupported()) return false;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return Boolean(await registration?.pushManager.getSubscription());
}

export async function sendTestPush() {
  await fetch("/api/push/test", { method: "POST" });
}

export const LEAD_SOUNDS = [
  { id: "malybo", label: "Malybo", hint: "Três notas suaves" },
  { id: "sino", label: "Sino", hint: "Sino limpo" },
  { id: "moeda", label: "Moeda", hint: "Plim de venda" },
  { id: "bolha", label: "Bolha", hint: "Curto e discreto" },
  { id: "alerta", label: "Alerta", hint: "Mais chamativo" },
  { id: "padrao", label: "Padrão do celular", hint: "O som que o Android usa" },
] as const;

/** Link the Android app understands (opens its settings screen). */
export function appLink(path: string): string {
  return `intent://${path}#Intent;scheme=malybocrm;package=br.com.malybo.crm;end`;
}
