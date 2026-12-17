import {
  Bot,
  Boxes,
  Building2,
  FileText,
  KeyRound,
  LayoutGrid,
  Palette,
  Puzzle,
  Smartphone,
  User,
  type LucideIcon,
} from 'lucide-react';

/**
 * Settings sections. The address keeps `?tab=`, so links saved by people keep
 * working: names that no longer exist are sent to where the thing lives now.
 */
export const SETTINGS_SECTIONS = [
  // Only the phone has this one: the list that opens each section.
  'overview',
  'profile',
  'appearance',
  'mobile',
  'company',
  'agents',
  'templates',
  'plugins',
  'apps',
  'api',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

type SectionGroup = 'you' | 'company' | 'service' | 'connections' | 'platform';

export const SECTION_META: Record<SettingsSection, { icon: LucideIcon; group: SectionGroup | null }> = {
  overview: { icon: LayoutGrid, group: null },
  profile: { icon: User, group: 'you' },
  appearance: { icon: Palette, group: 'you' },
  mobile: { icon: Smartphone, group: 'you' },
  company: { icon: Building2, group: 'company' },
  agents: { icon: Bot, group: 'service' },
  templates: { icon: FileText, group: 'service' },
  plugins: { icon: Puzzle, group: 'connections' },
  apps: { icon: Boxes, group: 'platform' },
  api: { icon: KeyRound, group: 'platform' },
};

/** Sections only the platform master can see. */
export const PLATFORM_ADMIN_SECTIONS: readonly SettingsSection[] = ['apps', 'api'];

export const SETTINGS_GROUPS: readonly SectionGroup[] = ['you', 'company', 'service', 'connections', 'platform'];

/** The sections of a group that this person can open. */
export function sectionsOf(group: SectionGroup, isMaster: boolean): SettingsSection[] {
  return SETTINGS_SECTIONS.filter(
    (section) => SECTION_META[section].group === group && (isMaster || !PLATFORM_ADMIN_SECTIONS.includes(section)),
  );
}

/** Where a name from the old layout lives now. */
const MOVED: Record<string, string> = {
  security: '/settings?tab=profile',
  members: '/settings?tab=company',
  whatsapp: '/settings?tab=plugins&plugin=whatsapp',
  integrations: '/settings?tab=plugins&plugin=meta',
  'meta-integrations': '/settings?tab=plugins&plugin=meta',
  deals: '/settings',
  fields: '/contacts?abrir=campos',
  'custom-fields': '/contacts?abrir=campos',
  tags: '/contacts?abrir=etiquetas',
  'quick-replies': '/inbox',
};

/** New address for an old `?tab=` value, or null when it is still current. */
export function movedSection(raw: string | null): string | null {
  return raw && Object.hasOwn(MOVED, raw) ? MOVED[raw] : null;
}

/** `?tab=` → section. Anything unknown is the list (phone) or the profile (computer). */
export function resolveSection(raw: string | null): SettingsSection {
  return raw && (SETTINGS_SECTIONS as readonly string[]).includes(raw) ? (raw as SettingsSection) : 'overview';
}
