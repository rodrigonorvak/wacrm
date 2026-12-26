'use client';

/** Small pieces shared by the forms of the steps. */

import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** Choices that are few and short. */
export function Choose<T extends string>({ label, value, options, onChange, className }: {
  label: string; value: T; options: [T, string][]; onChange: (value: T) => void; className?: string;
}) {
  return (
    <div className={cn('min-w-0 flex-1', className)}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger size="sm" aria-label={label} className="border-input w-full data-[size=sm]:h-10 data-[size=sm]:rounded-md bg-[var(--flow-card)]">
          <SelectValue>{(key: string) => options.find(([id]) => id === key)?.[1] ?? 'Item apagado'}</SelectValue>
        </SelectTrigger>
        <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

export const Label = ({ children }: { children: React.ReactNode }) => <p className="mb-1.5 text-[13px]">{children}</p>;

/** The small buttons at the top of a content. */
export const TOOL = 'text-muted-foreground hover:text-foreground flex size-8 items-center justify-center rounded-md hover:bg-[var(--flow-card)] disabled:opacity-30 [&_svg]:size-4';

export const Problems = ({ list }: { list: { message: string }[] }) => list.length === 0 ? null : (
  <ul className="mt-2 flex flex-col gap-1 text-xs leading-relaxed text-[var(--flow-no)]">
    {[...new Set(list.map(({ message }) => message))].map((message) => <li key={message}>{message}</li>)}
  </ul>
);
