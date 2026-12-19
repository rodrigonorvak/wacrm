'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAdminAccess } from '@/components/admin/admin-access';
import { cn } from '@/lib/utils';

const TABS = [
  ['/central/anuncios', 'Visão geral'],
  ['/central/anuncios/campanhas', 'Campanhas'],
] as const;
/** Only the owner hands accounts over and approves what the agent schedules. */
const OWNER_TABS = [...TABS, ['/central/anuncios/mapa', 'Gestores'], ['/central/anuncios/aprovacoes', 'Aprovações']] as const;

export function AdsTabs() {
  const pathname = usePathname();
  const { isOwner } = useAdminAccess();
  return (
    <nav aria-label="Anúncios" className="mb-5 flex w-fit gap-1 rounded-xl bg-card p-1 shadow-sm max-lg:w-full max-lg:rounded-full">
      {(isOwner ? OWNER_TABS : TABS).map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? 'page' : undefined}
          className={cn(
            'flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors max-lg:flex-auto max-lg:rounded-full max-lg:px-1.5 max-sm:text-[13px]',
            pathname === href ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
