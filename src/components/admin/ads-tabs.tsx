'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAdminAccess } from '@/components/admin/admin-access';
import { cn } from '@/lib/utils';

const TABS = [
  ['/central/anuncios', 'Campanhas'],
  ['/central/anuncios/mapa', 'Mapa'],
] as const;

/** Only the owner hands accounts over, so only the owner has a second tab. */
export function AdsTabs() {
  const pathname = usePathname();
  const { isOwner } = useAdminAccess();
  if (!isOwner) return null;
  return (
    <nav aria-label="Anúncios" className="mb-5 flex w-fit gap-1 rounded-xl bg-card p-1 shadow-sm">
      {TABS.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? 'page' : undefined}
          className={cn(
            'flex min-h-10 items-center rounded-lg px-4 text-sm font-medium',
            pathname === href ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
