"use client";

import { useEffect, useState } from "react";
import { BellRing, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
}

async function subscribe(registration: ServiceWorkerRegistration): Promise<PushSubscription> {
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  const response = await fetch("/api/push/key");
  if (!response.ok) throw new Error("push key unavailable");
  const { publicKey } = (await response.json()) as { publicKey: string };
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
}

const DISMISS_KEY = "crm:push-card-dismissed";

/**
 * Lead notifications on the phone. In the installed app it asks once;
 * after permission, it keeps this device registered every time the CRM opens.
 */
export function PushSetup() {
  const [showCard, setShowCard] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    let alive = true;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(async (registration) => {
        if (Notification.permission === "granted") {
          const sub = await subscribe(registration);
          await saveSubscription(sub);
          return;
        }
        const installed =
          window.matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
        if (alive && Notification.permission === "default" && installed && sessionStorage.getItem(DISMISS_KEY) !== "1") {
          setShowCard(true);
        }
      })
      .catch((error) => console.error("[push] setup failed:", error));
    return () => {
      alive = false;
    };
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Notificações bloqueadas. Libere nas configurações do celular.");
        setShowCard(false);
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const sub = await subscribe(registration);
      await saveSubscription(sub);
      setShowCard(false);
      await fetch("/api/push/test", { method: "POST" });
      toast.success("Pronto! Você vai receber um aviso a cada lead novo.");
    } catch (error) {
      console.error("[push] enable failed:", error);
      toast.error("Não foi possível ativar as notificações.");
    } finally {
      setBusy(false);
    }
  };

  if (!showCard) return null;
  return (
    <div className="crm-page-enter fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-xl border border-border bg-card p-4 shadow-xl sm:right-4 sm:left-auto sm:mx-0">
      <button
        type="button"
        aria-label="Fechar"
        onClick={() => {
          sessionStorage.setItem(DISMISS_KEY, "1");
          setShowCard(false);
        }}
        className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
      >
        <X className="size-4" />
      </button>
      <div className="flex gap-3 pr-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <BellRing className="size-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-foreground">Avisar quando cair um lead?</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Você recebe uma notificação no celular a cada lead novo, mesmo com o app fechado.</p>
          <Button size="sm" className="mt-3 rounded-md" onClick={enable} disabled={busy}>
            Ativar notificações
          </Button>
        </div>
      </div>
    </div>
  );
}
