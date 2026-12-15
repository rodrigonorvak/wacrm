"use client";

import { useEffect, useRef, useState } from "react";
import { BellOff, BellRing, Check, ChevronRight, Pause, Play, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  LEAD_SOUNDS,
  appLink,
  disablePush,
  enablePush,
  isInstalledApp,
  isSubscribed,
  pushSupported,
  sendTestPush,
} from "@/lib/push/client";

type Status = "loading" | "unsupported" | "on" | "off" | "blocked";
const SOUND_KEY = "crm:lead-sound";

export function MobilePanel() {
  const [status, setStatus] = useState<Status>("loading");
  const [busy, setBusy] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [sound, setSound] = useState("malybo");
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      const app = isInstalledApp();
      const saved = localStorage.getItem(SOUND_KEY) ?? "malybo";
      if (!pushSupported()) {
        if (alive) {
          setInApp(app);
          setSound(saved);
          setStatus("unsupported");
        }
        return;
      }
      const subscribed = await isSubscribed();
      if (!alive) return;
      setInApp(app);
      setSound(saved);
      setStatus(Notification.permission === "denied" ? "blocked" : subscribed ? "on" : "off");
    };
    void run();
    return () => {
      alive = false;
      audio.current?.pause();
    };
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (status === "on") {
        await disablePush();
        setStatus("off");
        toast.success("Notificações desligadas neste aparelho");
      } else {
        const result = await enablePush();
        if (result === "granted") {
          setStatus("on");
          await sendTestPush();
          toast.success("Notificações ligadas. Enviamos um teste.");
        } else {
          setStatus(result === "denied" ? "blocked" : "off");
          if (result === "denied") toast.error("O celular bloqueou as notificações do CRM.");
        }
      }
    } catch {
      toast.error("Não foi possível mudar as notificações.");
    } finally {
      setBusy(false);
    }
  };

  const preview = (id: string) => {
    audio.current?.pause();
    if (playing === id || id === "padrao") {
      setPlaying(null);
      return;
    }
    const player = new Audio(`/app/sounds/${id}.wav`);
    audio.current = player;
    setPlaying(id);
    player.onended = () => setPlaying(null);
    void player.play().catch(() => setPlaying(null));
  };

  const choose = (id: string) => {
    setSound(id);
    localStorage.setItem(SOUND_KEY, id);
    if (inApp) {
      // The Android app saves the sound and plays it once.
      window.location.href = appLink(`som?s=${id}`);
    } else {
      toast.info("O som é aplicado no app Malybo CRM do Android.");
    }
  };

  const statusText: Record<Status, string> = {
    loading: "Verificando…",
    unsupported: "Este navegador não recebe notificações",
    on: "Ligadas neste aparelho",
    off: "Desligadas neste aparelho",
    blocked: "Bloqueadas nas configurações do celular",
  };

  return (
    <div className="mx-auto max-w-xl space-y-7">
      <div>
        <h2 className="text-lg font-semibold text-foreground max-lg:sr-only">Celular e notificações</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Aviso a cada lead novo, com o som que você escolher. Vale para este aparelho.
        </p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center gap-3 p-4">
          <span
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-xl",
              status === "on" ? "bg-emerald-500/12 text-emerald-600" : "bg-muted text-muted-foreground",
            )}
          >
            {status === "on" ? <BellRing className="size-5" /> : <BellOff className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-foreground">Notificações de lead novo</p>
            <p className="text-[13px] text-muted-foreground">{statusText[status]}</p>
          </div>
          {(status === "on" || status === "off") && (
            <button
              type="button"
              role="switch"
              aria-checked={status === "on"}
              aria-label="Notificações de lead novo"
              disabled={busy}
              onClick={toggle}
              className={cn(
                "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60",
                status === "on" ? "bg-primary" : "bg-muted-foreground/30",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform duration-200",
                  status === "on" && "translate-x-5",
                )}
              />
            </button>
          )}
        </div>
        {status === "on" && (
          <button
            type="button"
            onClick={async () => {
              await sendTestPush();
              toast.success("Teste enviado. Deve chegar em alguns segundos.");
            }}
            className="flex w-full items-center gap-3 border-t border-border px-4 py-3.5 text-left text-[15px] text-foreground active:bg-muted/60"
          >
            <Send className="size-4 text-muted-foreground" />
            <span className="flex-1">Enviar notificação de teste</span>
            <ChevronRight className="size-4 text-muted-foreground/60" />
          </button>
        )}
        {status === "blocked" && (
          <p className="border-t border-border px-4 py-3 text-[13px] text-muted-foreground">
            Libere em Configurações do Android → Apps → Malybo CRM → Notificações.
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[13px] font-medium text-muted-foreground">Som da notificação</h3>
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {LEAD_SOUNDS.map((item) => (
            <div key={item.id} className="flex items-center gap-2 pr-2">
              <button
                type="button"
                onClick={() => choose(item.id)}
                className="flex min-h-[56px] flex-1 items-center gap-3 px-4 text-left active:bg-muted/60"
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                    sound === item.id ? "border-primary bg-primary text-white" : "border-muted-foreground/35",
                  )}
                >
                  {sound === item.id && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-foreground">{item.label}</span>
                  <span className="block text-[12px] text-muted-foreground">{item.hint}</span>
                </span>
              </button>
              {item.id !== "padrao" && (
                <button
                  type="button"
                  aria-label={`Ouvir ${item.label}`}
                  onClick={() => preview(item.id)}
                  className="flex size-10 items-center justify-center rounded-full text-primary active:bg-primary/10"
                >
                  {playing === item.id ? <Pause className="size-4" /> : <Play className="size-4" />}
                </button>
              )}
            </div>
          ))}
        </div>
        {!inApp && (
          <p className="mt-2 flex items-start gap-2 px-1 text-[12px] text-muted-foreground">
            <Smartphone className="mt-0.5 size-3.5 shrink-0" />
            O som escolhido vale no app Malybo CRM do Android (versão 1.1 ou mais nova). Aqui você pode ouvir cada um.
          </p>
        )}
      </section>

      {inApp && (
        <section className="overflow-hidden rounded-2xl border border-border bg-card">
          <a
            href={appLink("ajustes")}
            className="flex items-center gap-3 px-4 py-3.5 text-[15px] text-foreground active:bg-muted/60"
          >
            <Smartphone className="size-4 text-muted-foreground" />
            <span className="flex-1">
              Vibração, tela bloqueada e mais
              <span className="block text-[12px] text-muted-foreground">Abre os ajustes de notificação do Android</span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground/60" />
          </a>
        </section>
      )}

      {status === "off" && (
        <Button className="w-full rounded-xl" size="lg" onClick={toggle} disabled={busy}>
          Ligar notificações
        </Button>
      )}
    </div>
  );
}
