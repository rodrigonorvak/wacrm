'use client';

import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { SECTION_META, SETTINGS_GROUPS, sectionsOf, type SettingsSection } from './settings-sections';

/** Settings menu on the computer. The phone uses SettingsOverview instead. */
export function SettingsRail({
  active,
  onSelect,
  isMaster,
}: {
  active: SettingsSection;
  onSelect: (section: SettingsSection) => void;
  isMaster: boolean;
}) {
  const t = useTranslations('Settings');
  return (
    <nav aria-label={t('sectionsAriaLabel')} className="space-y-5">
      {SETTINGS_GROUPS.map((group) => {
        // Sound and alerts belong to the phone app.
        const items = sectionsOf(group, isMaster).filter((section) => section !== 'mobile');
        if (items.length === 0) return null;
        return (
          <div key={group}>
            <p className="px-3 pb-1.5 text-xs text-muted-foreground">{t(`groups.${group}`)}</p>
            {items.map((section) => {
              const Icon = SECTION_META[section].icon;
              const isActive = section === active;
              return (
                <button
                  key={section}
                  type="button"
                  onClick={() => onSelect(section)}
                  data-warm-href={`/settings?tab=${section}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                    isActive
                      ? 'bg-field font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-field/60 hover:text-foreground',
                  )}
                >
                  <Icon className={cn('size-4 shrink-0', isActive && 'text-primary')} />
                  {t(`sections.${section}`)}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
