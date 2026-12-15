import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TINTS = ["#e10073", "#7c3aed", "#2563eb", "#0d9488", "#d97706", "#db2777"];

function tintOf(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

/** Photo or first letter; the same name always gets the same color. */
export function InitialAvatar({
  name,
  src,
  className,
  children,
}: {
  name: string;
  src?: string | null;
  className?: string;
  /** Status dot or badge on the corner. */
  children?: ReactNode;
}) {
  const tint = tintOf(name);
  return (
    <span className={cn("relative flex size-12 shrink-0 text-[17px]", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full rounded-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-full items-center justify-center rounded-full font-semibold"
          style={{
            backgroundColor: `color-mix(in srgb, ${tint} 17%, transparent)`,
            color: `color-mix(in srgb, ${tint} 72%, var(--foreground))`,
          }}
        >
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
      )}
      {children}
    </span>
  );
}
