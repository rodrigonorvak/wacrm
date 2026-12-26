"use client";

/**
 * The slim bar on top of every page. The shell draws it once (header.tsx);
 * each page puts its name, tabs, filters and buttons in it with <PageBar>.
 *
 * On the phone there is no room for that: the same pieces stay in the page,
 * where <PageBar> was written.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { useIsPhone } from "@/hooks/use-is-phone";
import { cn } from "@/lib/utils";

export interface Crumb {
  href: string;
  label: string;
}

interface PageBarSlots {
  start: HTMLElement | null;
  end: HTMLElement | null;
  setStart: (element: HTMLElement | null) => void;
  setEnd: (element: HTMLElement | null) => void;
  /** Where the section name leads, when a page overrides it. */
  section: Crumb | null;
  setSection: (section: Crumb | null) => void;
}

const PageBarContext = createContext<PageBarSlots | null>(null);

export function PageBarProvider({ children }: { children: ReactNode }) {
  const [start, setStart] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const [section, setSection] = useState<Crumb | null>(null);
  const value = useMemo(
    () => ({ start, end, setStart, setEnd, section, setSection }),
    [start, end, section],
  );
  return <PageBarContext.Provider value={value}>{children}</PageBarContext.Provider>;
}

export function usePageBarSlots() {
  return useContext(PageBarContext);
}

export function PageBar({
  title,
  parents = [],
  section,
  start,
  children,
  className,
  desktopOnly = false,
}: {
  /** Name of an inner page. The section's own name is already in the bar. */
  title?: ReactNode;
  /** Pages between the section and this one. */
  parents?: Crumb[];
  /** Replaces the section link, to return to where the person came from. */
  section?: Crumb;
  /** Next to the name: tabs, a selector, a count. */
  start?: ReactNode;
  /** On the right: filters and buttons. */
  children?: ReactNode;
  /** Layout of the pieces when they stay in the page (phone). */
  className?: string;
  /** The phone has its own version of this. */
  desktopOnly?: boolean;
}) {
  const slots = usePageBarSlots();
  const isPhone = useIsPhone();
  const setSection = slots?.setSection;
  const sectionHref = section?.href;
  const sectionLabel = section?.label;

  useEffect(() => {
    if (!setSection || !sectionHref || !sectionLabel) return;
    setSection({ href: sectionHref, label: sectionLabel });
    return () => setSection(null);
  }, [setSection, sectionHref, sectionLabel]);

  if (isPhone || !slots) {
    if (isPhone && desktopOnly) return null;
    return (
      <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
        {title && (
          <h2 className="w-full min-w-0 truncate text-xl font-semibold text-foreground">{title}</h2>
        )}
        {start}
        {children}
      </div>
    );
  }

  return (
    <>
      {slots.start &&
        createPortal(
          <>
            {parents.map((parent) => (
              <span key={parent.href} className="flex shrink-0 items-center gap-1">
                <Separator />
                <CrumbLink {...parent} />
              </span>
            ))}
            {title && (
              <span className="flex min-w-0 items-center gap-1">
                <Separator />
                <h1 className="truncate text-sm font-semibold text-foreground">{title}</h1>
              </span>
            )}
            {start && <div className="ml-3 flex min-w-0 items-center gap-2">{start}</div>}
          </>,
          slots.start,
        )}
      {slots.end && children && createPortal(children, slots.end)}
    </>
  );
}

export function CrumbLink({ href, label }: Crumb) {
  return (
    <Link
      href={href}
      data-warm-href={href}
      className="shrink-0 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      {label}
    </Link>
  );
}

function Separator() {
  return <ChevronRight className="size-4 shrink-0 text-primary" aria-hidden />;
}

/** Muted text beside the page's name. */
export function PageBarNote({ children }: { children: ReactNode }) {
  return <span className="truncate text-[13px] text-muted-foreground">{children}</span>;
}

/** Tabs or filters inside the bar. */
export function PageBarTabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] max-lg:-mx-1 max-lg:px-1"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="radio"
          aria-checked={value === item.id}
          onClick={() => onChange(item.id)}
          className={cn(
            "h-8 shrink-0 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors max-lg:h-11 max-lg:px-4 max-lg:text-sm",
            value === item.id
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
