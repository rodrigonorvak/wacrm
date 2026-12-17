"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, ChevronsUpDown, LogOut, Moon, Sun } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { useGlassTheme } from "@/hooks/use-glass-theme";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

/** The person's card at the foot of the menu; it unfolds upward when opened. */
export function AccountMenu({
  roleLabel,
  collapsed,
  onNavigate,
  extra,
}: {
  roleLabel: string | null;
  collapsed: boolean;
  onNavigate?: () => void;
  extra?: ReactNode;
}) {
  const { profile, account, accountId, signOut } = useAuth();
  const { state, update } = useGlassTheme(accountId);
  const [open, setOpen] = useState(false);
  const name = profile?.full_name || profile?.email || "Minha conta";
  const initial = name.charAt(0).toUpperCase();
  const photo = (size: string) => (
    <Avatar className={cn("shrink-0", size)}>
      {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt="" /> : null}
      <AvatarFallback className="bg-white/20 text-sm font-semibold text-white">{initial}</AvatarFallback>
    </Avatar>
  );
  const row =
    "flex h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-medium text-white transition-colors outline-none hover:bg-white/12 focus-visible:bg-white/12";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Conta de ${name}`}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl p-2 text-left text-white transition-colors outline-none hover:bg-white/10 focus-visible:bg-white/10 data-popup-open:bg-white/10",
          collapsed && "lg:justify-center",
        )}
      >
        {photo("size-9")}
        <span className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
          <span className="block truncate text-sm font-medium">{name}</span>
          {roleLabel && <span className="block truncate text-xs text-white/65">{roleLabel}</span>}
        </span>
        <ChevronsUpDown className={cn("size-4 shrink-0 text-white/50", collapsed && "lg:hidden")} />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="account-card w-[272px] gap-0 rounded-3xl p-2 text-white"
      >
        <div className="flex flex-col items-center px-3 pt-5 pb-4 text-center">
          {photo("size-16 text-xl")}
          <p className="mt-3 text-[15px] leading-tight font-semibold text-balance">{name}</p>
          <p className="mt-1 text-xs text-white/70">
            {[roleLabel, account?.name !== profile?.full_name ? account?.name : null].filter(Boolean).join(", ")}
          </p>
        </div>
        <Segmented
          tone="brand"
          aria-label="Tema"
          value={state.active ? "dark" : "light"}
          onChange={(mode) => update({ mode })}
          options={[
            { value: "light", label: <><Sun className="size-4" /> Claro</> },
            { value: "dark", label: <><Moon className="size-4" /> Escuro</> },
          ]}
        />
        <Link
          href="/settings?tab=profile"
          onClick={() => { setOpen(false); onNavigate?.(); }}
          className={cn(row, "mt-2")}
        >
          Meu perfil <ChevronRight className="size-4 text-white/50" />
        </Link>
        {extra}
        <button type="button" onClick={() => void signOut()} className={row}>
          Sair <LogOut className="size-4 text-white/50" />
        </button>
      </PopoverContent>
    </Popover>
  );
}
