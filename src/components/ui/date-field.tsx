"use client";

import { useState } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { useLocale } from "next-intl";

import { cn } from "@/lib/utils";
import { formatScheduledDate, toDateKey } from "@/lib/schedule-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MonthGrid } from "@/components/ui/month-grid";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const TRIGGER =
  "flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-2xl border border-transparent bg-field px-4 text-left text-sm text-foreground transition-colors outline-none focus-visible:border-primary/60 focus-visible:bg-field-focus data-popup-open:border-primary/60 data-popup-open:bg-field-focus disabled:opacity-50 max-sm:text-base";

type FieldProps = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Shows a way back to "no value". */
  clearable?: boolean;
  className?: string;
  "aria-label"?: string;
};

function firstOfMonth(value: string): Date {
  const [year, month] = value.split("-").map(Number);
  const today = new Date();
  return year && month ? new Date(year, month - 1, 1) : new Date(today.getFullYear(), today.getMonth(), 1);
}

/** Replaces the browser's date input. `value` is "YYYY-MM-DD" or "". */
export function DateField({
  value, onChange, id, placeholder = "Escolher data", disabled, clearable, min, className, "aria-label": ariaLabel,
}: FieldProps & { min?: string }) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => firstOfMonth(value));
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setMonth(firstOfMonth(value));
        setOpen(next);
      }}
    >
      <PopoverTrigger id={id} disabled={disabled} aria-label={ariaLabel} className={cn(TRIGGER, className)}>
        <span className={cn("truncate", !value && "text-muted-foreground")}>
          {formatScheduledDate(value, locale) ?? placeholder}
        </span>
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[304px] gap-2">
        <MonthGrid month={month} onMonthChange={setMonth} date={value || null} onDateChange={pick} min={min} />
        <div className="flex justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={() => pick(toDateKey(new Date()))}>Hoje</Button>
          {clearable && value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => pick("")}>Limpar</Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const SLOTS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** "930" → "09:30" while typing; null while it is not a time yet. */
export function parseTime(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  if (digits.length < 3 || digits.length > 4) return null;
  const hour = Number(digits.slice(0, -2));
  const minute = Number(digits.slice(-2));
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Replaces the browser's time input. `value` is "HH:MM" or "". */
export function TimeField({
  value, onChange, id, placeholder = "Escolher hora", disabled, clearable, className, "aria-label": ariaLabel,
}: FieldProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const current = value.slice(0, 5);
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  // Open on the chosen time, or on the start of the day's work.
  const near = SLOTS.findLast((slot) => slot <= (current || "09:00"));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setText(current);
        setOpen(next);
      }}
    >
      <PopoverTrigger id={id} disabled={disabled} aria-label={ariaLabel} className={cn(TRIGGER, className)}>
        <span className={cn("truncate tabular-nums", !current && "text-muted-foreground")}>{current || placeholder}</span>
        <Clock className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-44 gap-2 p-2">
        <Input
          value={text}
          inputMode="numeric"
          placeholder="00:00"
          aria-label="Digitar a hora"
          onChange={(event) => {
            setText(event.target.value);
            const time = parseTime(event.target.value);
            if (time) onChange(time);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const time = parseTime(text);
            if (time) pick(time);
          }}
        />
        <ul className="max-h-56 overflow-y-auto">
          {SLOTS.map((slot) => (
            <li key={slot}>
              <button
                type="button"
                ref={slot === near ? (node) => { node?.scrollIntoView({ block: "center" }); } : undefined}
                onClick={() => pick(slot)}
                className={cn(
                  "w-full rounded-xl px-3 py-2 text-left text-sm tabular-nums transition-colors outline-none hover:bg-field focus-visible:bg-field",
                  slot === current && "font-medium text-primary",
                )}
              >
                {slot}
              </button>
            </li>
          ))}
        </ul>
        {clearable && current && (
          <Button type="button" variant="ghost" size="sm" onClick={() => pick("")}>Limpar</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
