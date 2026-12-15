"use client";

import { useEffect, useState } from "react";
import { BellRing, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enablePush, isInstalledApp, pushSupported, registerWorker, rememberInstalledApp, sendTestPush, syncSubscription } from "@/lib/push/client";

const DISMISS_KEY = "crm:push-card-dismissed";

/**
 * Lead notifications on the phone. In the installed app it asks once;
 * after permission, it keeps this device registered every time the CRM opens.
 */
export function PushSetup() {
  const [showCard, setShowCard] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) return;
    rememberInstalledApp();
    let alive = true;
    registerWorker()
      .then(async (registration) => {
        if (Notification.permission === "granted") {
          await syncSubscription(registration);
          return;
        }
        if (alive && Notification.permission === "default" && isInstalledApp() && sessionStorage.getItem(DISMISS_KEY) !== "1") {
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
      const permission = await enablePush();
      setShowCard(false);
      if (permission !== "granted") {
        toast.error("Notificações bloqueadas. Libere nas configurações do celular.");
        return;
      }
      await sendTestPush();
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
    <div className="crm-page-enter fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-50 lg:bottom-3 mx-auto max-w-md rounded-xl border border-border bg-card p-4 shadow-xl sm:right-4 sm:left-auto sm:mx-0">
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
