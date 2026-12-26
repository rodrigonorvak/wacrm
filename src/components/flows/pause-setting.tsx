"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { useAuth } from "@/hooks/use-auth";
import { createClient } from "@/lib/supabase/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const OPTIONS = [0, 15, 30, 60, 120, 480, 1440];

/** How long the bot stays quiet after someone on the team answers. */
export function PauseSetting() {
  const t = useTranslations("Flows.list");
  const { accountId, canEditSettings } = useAuth();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void createClient()
      .from("accounts")
      .select("automation_pause_minutes")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive && data) setMinutes(data.automation_pause_minutes as number);
      });
    return () => {
      alive = false;
    };
  }, [accountId]);

  if (minutes === null) return null;

  const label = (value: number) =>
    value === 0
      ? t("pauseNone")
      : value % 60 === 0
        ? t("pauseHours", { count: value / 60 })
        : t("pauseMinutes", { count: value });

  const change = async (value: number) => {
    const previous = minutes;
    setMinutes(value);
    setSaving(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ automation_pause_minutes: value }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(t("pauseSaved"));
    } catch {
      setMinutes(previous);
      toast.error(t("pauseError"));
    } finally {
      setSaving(false);
    }
  };

  const options = OPTIONS.includes(minutes) ? OPTIONS : [...OPTIONS, minutes].sort((a, b) => a - b);

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span id="pause-setting-label">{t("pauseLabel")}</span>
      <Select
        value={String(minutes)}
        onValueChange={(value) => void change(Number(value))}
        disabled={!canEditSettings || saving}
      >
        <SelectTrigger aria-labelledby="pause-setting-label" className="w-auto min-w-32">
          <SelectValue>{(value: string) => label(Number(value))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((value) => (
            <SelectItem key={value} value={String(value)}>
              {label(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
