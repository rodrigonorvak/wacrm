"use client";

import { useEffect, useState } from "react";
import { Loader2, LockKeyhole } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { minutesLeft } from "@/lib/support-access";

/** Whose company this is, for how long, and the way out. */
export function SupportBar({ accountName, expiresAt }: { accountName: string; expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);
  const left = minutesLeft(expiresAt, now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // Over: back to the Central instead of a screen the server now refuses.
  useEffect(() => {
    if (left === 0) window.location.assign("/central");
  }, [left]);

  const leave = async () => {
    setLeaving(true);
    const response = await fetch("/api/platform-admin/support-session", { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setLeaving(false);
      toast.error("Não foi possível encerrar o acesso à conta");
      return;
    }
    window.location.assign("/central");
  };

  return (
    <section
      aria-label="Acesso de suporte"
      className="dash-panel crm-page-enter mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 p-4 lg:px-5"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <LockKeyhole className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1 basis-52">
        <p className="truncate text-sm font-semibold text-foreground">{accountName}</p>
        <p className="text-sm text-muted-foreground">
          Só integrações e automações. Conversas e leads ficam fechados. Termina em {left} min.
        </p>
      </div>
      <Button variant="outline" onClick={() => void leave()} disabled={leaving} className="max-sm:w-full">
        {leaving && <Loader2 className="size-4 animate-spin" />}
        Encerrar acesso
      </Button>
    </section>
  );
}
