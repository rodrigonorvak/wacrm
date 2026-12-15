"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight, LockKeyhole, LogOut, Settings, Smartphone, type LucideIcon } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePlatformFeatureAccess } from "@/components/platform/feature-access-provider";
import { navItems } from "@/components/layout/sidebar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

// The tab bar already holds these.
const IN_TAB_BAR = new Set(["/pipelines", "/inbox", "/contacts", "/notifications"]);

const TONES: Record<string, string> = {
  "/dashboard": "bg-sky-500",
  "/calendar": "bg-orange-500",
  "/monitor": "bg-emerald-500",
  "/agents": "bg-violet-500",
  "/broadcasts": "bg-rose-500",
  "/forms": "bg-pink-500",
  "/automations": "bg-amber-500",
  "/flows": "bg-indigo-500",
};

function Row({
  href,
  icon: Icon,
  label,
  tone,
  locked,
  onClick,
}: {
  href?: string;
  icon: LucideIcon;
  label: string;
  tone: string;
  locked?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[9px] text-white", tone)}>
        <Icon className="size-[18px]" strokeWidth={2} />
      </span>
      <span className="flex-1 text-[15px] font-medium text-foreground">{label}</span>
      {locked ? (
        <LockKeyhole className="size-4 text-muted-foreground" />
      ) : (
        <ChevronRight className="size-4 text-muted-foreground/60" />
      )}
    </>
  );
  const className =
    "flex min-h-[52px] w-full items-center gap-3 px-4 text-left transition-colors active:bg-muted/70 [-webkit-tap-highlight-color:transparent]";
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    );
  }
  if (locked || !href) return <div className={cn(className, "opacity-50")}>{body}</div>;
  return (
    <Link href={href} className={className}>
      {body}
    </Link>
  );
}

function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section>
      {title && <h2 className="mb-1.5 px-4 text-[13px] font-medium text-muted-foreground">{title}</h2>}
      <div className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-card shadow-[0_1px_2px_rgb(0_0_0_/_4%)]">
        {children}
      </div>
    </section>
  );
}

/** "Mais": the phone's app menu for everything outside the tab bar. */
export default function MorePage() {
  const t = useTranslations("Sidebar");
  const { profile, account, signOut } = useAuth();
  const { features, loading } = usePlatformFeatureAccess();
  const name = profile?.full_name || profile?.email || "Usuário";
  const initial = name.charAt(0).toUpperCase();

  const items = navItems.filter((item) => !IN_TAB_BAR.has(item.href));
  const sections = [...new Set(items.map((item) => item.section ?? "Geral"))];

  return (
    <div className="mx-auto max-w-lg space-y-6 pb-4">
      <Link
        href="/settings?tab=profile"
        className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-[0_1px_2px_rgb(0_0_0_/_4%)] active:bg-muted/70"
      >
        <Avatar className="size-14">
          {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt={name} /> : null}
          <AvatarFallback className="bg-primary/10 text-lg font-semibold text-primary">{initial}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold text-foreground">{name}</p>
          <p className="truncate text-[13px] text-muted-foreground">{account?.name ?? profile?.email}</p>
        </div>
        <ChevronRight className="size-4 text-muted-foreground/60" />
      </Link>

      {sections.map((section) => (
        <Group key={section} title={section === "Geral" ? undefined : section}>
          {items
            .filter((item) => (item.section ?? "Geral") === section)
            .map((item) => (
              <Row
                key={item.href}
                href={item.href}
                icon={item.icon}
                label={t(item.labelKey as string)}
                tone={TONES[item.href] ?? "bg-slate-500"}
                locked={Boolean(item.feature && (loading || !features[item.feature]))}
              />
            ))}
        </Group>
      ))}

      <Group title="Conta">
        <Row href="/settings?tab=mobile" icon={Smartphone} label="Celular e notificações" tone="bg-primary" />
        <Row href="/settings" icon={Settings} label={t("settings")} tone="bg-slate-500" />
        <Row icon={LogOut} label="Sair" tone="bg-red-500" onClick={signOut} />
      </Group>
    </div>
  );
}
