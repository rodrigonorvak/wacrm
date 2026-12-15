"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight, LockKeyhole, LogOut, Megaphone, Moon, Settings, Smartphone, Sun, type LucideIcon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePlatformFeatureAccess } from "@/components/platform/feature-access-provider";
import { useDarkMode } from "@/components/layout/mobile-header";
import { navItems } from "@/components/layout/sidebar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

// The tab bar already holds these.
const IN_TAB_BAR = new Set(["/dashboard", "/pipelines", "/inbox", "/contacts"]);
// Building forms, flows, automations and campaigns is computer work.
const COMPUTER_ONLY = new Set(["/forms", "/flows", "/automations", "/broadcasts"]);

function Tile({ href, icon: Icon, label, locked }: { href: string; icon: LucideIcon; label: string; locked: boolean }) {
  const className = "flex min-h-[116px] flex-col justify-between rounded-[28px] bg-card p-4 transition-transform";
  const body = (
    <>
      <span className="flex items-start justify-between">
        <span className="flex size-11 items-center justify-center rounded-full bg-muted text-foreground">
          <Icon className="size-5" strokeWidth={1.9} />
        </span>
        {locked && <LockKeyhole className="size-4 text-muted-foreground" aria-label="Bloqueado" />}
      </span>
      <span className="text-[15px] leading-tight font-semibold text-foreground">{label}</span>
    </>
  );
  return locked ? (
    <div className={cn(className, "opacity-55")}>{body}</div>
  ) : (
    <Link href={href} className={cn(className, "active:scale-[0.98]")}>
      {body}
    </Link>
  );
}

function Row({ href, icon: Icon, label, onClick }: { href?: string; icon: LucideIcon; label: string; onClick?: () => void }) {
  const className = "flex min-h-[60px] w-full items-center gap-3 px-3 text-left active:opacity-70 [-webkit-tap-highlight-color:transparent]";
  const body = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
        <Icon className="size-[18px]" strokeWidth={1.9} />
      </span>
      <span className="flex-1 text-[15px] font-medium text-foreground">{label}</span>
      {href && <ChevronRight className="size-4 text-muted-foreground" />}
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
}

/** "Mais": the phone's app menu for everything outside the tab bar. */
export default function MorePage() {
  const t = useTranslations("Sidebar");
  const { profile, account, signOut } = useAuth();
  const { features, loading } = usePlatformFeatureAccess();
  const { dark, toggle } = useDarkMode();
  const name = profile?.full_name || profile?.email || "Usuário";

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <Link href="/settings?tab=profile" className="flex items-center gap-3.5 rounded-[28px] bg-primary p-4 text-white transition-transform active:scale-[0.99]">
        <Avatar className="size-14">
          {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt={name} /> : null}
          <AvatarFallback className="bg-[#fff] text-lg font-semibold text-[#c90067]">{name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[18px] font-semibold">{name}</span>
          <span className="block truncate text-[13px] text-white/85">{account?.name ?? profile?.email}</span>
        </span>
        <span className="flex size-11 items-center justify-center rounded-full bg-[#fff] text-[#121214]">
          <ChevronRight className="size-5" />
        </span>
      </Link>

      <div className="crm-stagger grid grid-cols-2 gap-3">
        {navItems
          .filter((item) => !IN_TAB_BAR.has(item.href) && !COMPUTER_ONLY.has(item.href))
          .map((item) => (
            <Tile
              key={item.href}
              href={item.href}
              icon={item.icon}
              label={t(item.labelKey as string)}
              locked={Boolean(item.feature && (loading || !features[item.feature]))}
            />
          ))}
        <Tile
          href="/broadcasts/ads"
          icon={Megaphone}
          label="Anúncios"
          locked={loading || !features.broadcasts}
        />
      </div>

      <section className="rounded-[28px] bg-card p-2">
        <Row href="/settings" icon={Settings} label={t("settings")} />
        <Row href="/settings?tab=mobile" icon={Smartphone} label="Celular e notificações" />
        <Row icon={dark ? Sun : Moon} label={dark ? "Usar modo claro" : "Usar modo escuro"} onClick={toggle} />
        <Row icon={LogOut} label="Sair" onClick={signOut} />
      </section>
    </div>
  );
}
