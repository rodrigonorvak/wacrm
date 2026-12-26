'use client';

/** The panel that slides over the left of the board, and the handle that brings it back. */

import { ChevronLeft, ChevronRight, X } from 'lucide-react';

import { cn } from '@/lib/utils';

export const PANEL_WIDTH = 400;

export interface PanelControl {
  open: boolean;
  onClose: () => void;
}

const SLIDE = 'duration-300 ease-in-out motion-reduce:transition-none';

export function SidePanel({ open, onClose, label, children }: PanelControl & { label: string; children: React.ReactNode }) {
  return (
    <aside
      aria-label={label}
      inert={!open}
      onKeyDown={(e) => {
        // A window opened from the panel closes only itself.
        if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) onClose();
      }}
      className={cn(
        'absolute inset-y-0 left-0 z-10 flex w-full max-w-[400px] flex-col bg-[var(--flow-card)] shadow-[8px_0_28px_rgb(15_23_42_/_10%)] transition-[translate,visibility]',
        SLIDE,
        !open && 'invisible -translate-x-full'
      )}
    >
      {children}
    </aside>
  );
}

const HEADER_BUTTON = 'hover:bg-foreground/5 absolute top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md';

export function PanelHeader({ title, onBack, onClose, className, style }: {
  title: React.ReactNode;
  onBack?: () => void;
  onClose: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <header className={cn('relative flex h-14 shrink-0 items-center justify-center px-14', className)} style={style}>
      {onBack && <button type="button" onClick={onBack} aria-label="Voltar" className={cn(HEADER_BUTTON, 'left-2.5')}><ChevronLeft className="size-5" /></button>}
      {typeof title === 'string' ? <h2 className="truncate text-base font-semibold">{title}</h2> : title}
      <button type="button" onClick={onClose} aria-label="Fechar painel" className={cn(HEADER_BUTTON, 'right-2.5')}><X className="size-[18px]" /></button>
    </header>
  );
}

export function PanelHandle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const Icon = open ? ChevronLeft : ChevronRight;
  const label = open ? 'Recolher painel' : 'Abrir painel';
  return (
    <button
      type="button" onClick={onToggle} aria-label={label} title={label} aria-expanded={open}
      className={cn(
        'text-muted-foreground hover:text-foreground border-input absolute top-1/2 left-0 z-30 flex h-14 w-5 -translate-y-1/2 items-center justify-center rounded-r-lg border border-l-0 bg-[var(--flow-card)] transition-[translate,color]',
        SLIDE,
        // The bubble with the errors reads this class to stay out of the way.
        open && 'panel-open translate-x-[min(400px,calc(100vw-1.25rem))]'
      )}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
