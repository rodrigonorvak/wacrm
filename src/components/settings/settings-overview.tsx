'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/hooks/use-auth';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { SECTION_META, SETTINGS_GROUPS, sectionsOf, type SettingsSection } from './settings-sections';

/** Settings on the phone: each row opens a screen of its own. */
export function SettingsOverview({
  onSelect,
  isMaster,
}: {
  onSelect: (section: SettingsSection) => void;
  isMaster: boolean;
}) {
  const t = useTranslations('Settings');
  const { profile, accountRole } = useAuth();
  const name = profile?.full_name || profile?.email || '';

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => onSelect('profile')}
        className="flex w-full items-center gap-4 rounded-[28px] bg-card p-5 text-left active:opacity-70"
      >
        <Avatar className="size-14">
          {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt="" /> : null}
          <AvatarFallback className="bg-primary text-lg font-semibold text-white">
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold text-foreground">{name}</span>
          {accountRole && (
            <span className="block text-[13px] text-muted-foreground">{t(`roles.${accountRole}`)}</span>
          )}
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </button>

      {SETTINGS_GROUPS.map((group) => {
        const items = sectionsOf(group, isMaster);
        if (items.length === 0) return null;
        return (
          <section key={group} className="rounded-[28px] bg-card p-2">
            <h2 className="px-4 pt-3 pb-1 text-[13px] text-muted-foreground">{t(`groups.${group}`)}</h2>
            {items.map((section) => {
              const Icon = SECTION_META[section].icon;
              return (
                <button
                  key={section}
                  type="button"
                  onClick={() => onSelect(section)}
                  data-warm-href={`/settings?tab=${section}`}
                  className="flex min-h-14 w-full items-center gap-3.5 rounded-[20px] px-4 text-left active:bg-field"
                >
                  <Icon className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                  <span className="min-w-0 flex-1 truncate text-[16px] text-foreground">{t(`sections.${section}`)}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
