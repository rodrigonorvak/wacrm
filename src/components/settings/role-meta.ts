import type { AccountRole } from '@/lib/auth/roles';
import type { ChipVariant } from './settings-chip';

/** Tone of the role text in Settings. */
export const ROLE_META: Record<AccountRole, { variant: ChipVariant }> = {
  owner: { variant: 'owner' },
  admin: { variant: 'admin' },
  agent: { variant: 'muted' },
  viewer: { variant: 'muted' },
};
