"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * One control for picking between two or three options. The chosen option is a
 * single pill that slides, instead of two buttons side by side.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  tone = "default",
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: React.ReactNode; title?: string }>;
  disabled?: boolean;
  className?: string;
  /** "brand": on top of the magenta menu. */
  tone?: "default" | "brand";
  "aria-label"?: string;
}) {
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "relative grid h-11 rounded-full p-1",
        tone === "brand" ? "bg-black/20" : "bg-field",
        disabled && "opacity-50",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-1 left-1 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          tone === "brand" ? "bg-white" : "chip-on",
        )}
        style={{
          width: `calc((100% - 0.5rem) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.title}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 flex min-w-0 items-center justify-center gap-1.5 truncate rounded-full px-3 text-sm font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              tone === "brand"
                ? active ? "text-[#a3004f]" : "text-white/80 hover:text-white"
                : active ? "chip-on-text" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
