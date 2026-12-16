"use client";

import { Moon, Sun } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useGlassTheme } from "@/hooks/use-glass-theme";
import { cn } from "@/lib/utils";

// Light (native #e10073) ↔ dark glass. Dark mode is the glass visual
// theme; it remembers the wallpaper chosen in Settings → Aparência.
export function ThemeToggle({ className }: { className?: string }) {
  const { accountId } = useAuth();
  return <ThemeSwitch themeKey={accountId} className={className} />;
}

/** Same switch outside the CRM, where there is no account in context. */
export function ThemeSwitch({ themeKey, className }: { themeKey: string | null; className?: string }) {
  const { state, update } = useGlassTheme(themeKey);
  const dark = state.installed && state.active;

  const toggle = () => {
    const root = document.documentElement;
    root.classList.add("crm-theme-switching");
    update({ installed: true, active: !dark });
    window.setTimeout(() => root.classList.remove("crm-theme-switching"), 400);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!themeKey}
      aria-label={dark ? "Mudar para o modo claro" : "Mudar para o modo escuro"}
      title={dark ? "Modo claro" : "Modo escuro"}
      className={cn(
        "relative flex size-10 items-center justify-center overflow-hidden rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:text-primary disabled:opacity-50",
        className,
      )}
    >
      <Sun
        className={cn(
          "absolute size-[18px] transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
          dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100",
        )}
      />
      <Moon
        className={cn(
          "absolute size-[18px] transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
          dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0",
        )}
      />
    </button>
  );
}
