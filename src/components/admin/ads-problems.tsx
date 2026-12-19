import { TriangleAlert } from 'lucide-react';

import type { AdsWarning } from '@/lib/platform-ads';

/** Accounts that did not answer; the rest of the screen goes on. */
export function Problems({ items }: { items: AdsWarning[] }) {
  if (items.length === 0) return null;
  return (
    <details className="dash-panel p-4 text-sm" open={items.length <= 3}>
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
        <TriangleAlert className="size-4 shrink-0 text-amber-600" />
        {items.length === 1 ? '1 aviso' : `${items.length} avisos`}. O restante foi carregado.
      </summary>
      <ul className="mt-2 space-y-1 text-muted-foreground">
        {items.map((item, index) => (
          <li key={index} className="break-words">
            <strong className="font-medium text-foreground">{item.name}:</strong>{' '}
            {item.reconnect ? 'o acesso venceu ou foi retirado na Meta. Conecte de novo.' : item.message}
          </li>
        ))}
      </ul>
    </details>
  );
}
