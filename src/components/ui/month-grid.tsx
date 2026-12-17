"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toDateKey } from "@/lib/schedule-date";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** One month of days to pick from. Dates travel as "YYYY-MM-DD". */
export function MonthGrid({
  month, onMonthChange, date, onDateChange, min, disabled = false,
}: {
  month: Date;
  onMonthChange: (month: Date) => void;
  date: string | null;
  onDateChange: (date: string) => void;
  /** Days before this one cannot be picked. */
  min?: string;
  disabled?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("Pipelines.scheduleDialog");
  const todayKey = toDateKey(new Date());
  const year = month.getFullYear();
  const index = month.getMonth();
  const blanks = new Date(year, index, 1).getDay();
  const total = new Date(year, index + 1, 0).getDate();
  const shift = (delta: number) => onMonthChange(new Date(year, index + delta, 1));

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Button type="button" variant="ghost" size="icon" aria-label={t("previousMonth")} onClick={() => shift(-1)}>
          <ChevronLeft className="size-4" />
        </Button>
        <span className="text-sm font-medium first-letter:uppercase">
          {month.toLocaleDateString(locale, { month: "long", year: "numeric" })}
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={t("nextMonth")} onClick={() => shift(1)}>
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={`weekday-${i}`} className="pb-1 text-xs text-muted-foreground">
            {new Date(2024, 0, 7 + i).toLocaleDateString(locale, { weekday: "narrow" })}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length: total }, (_, i) => {
          const day = new Date(year, index, i + 1);
          const key = toDateKey(day);
          return (
            <button
              key={key}
              type="button"
              disabled={disabled || (min !== undefined && key < min)}
              onClick={() => onDateChange(key)}
              aria-label={day.toLocaleDateString(locale, { dateStyle: "full" })}
              aria-pressed={key === date}
              className={cn(
                "mx-auto flex size-9 items-center justify-center rounded-full text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-30",
                key === date
                  ? "bg-primary font-medium text-white"
                  : key === todayKey
                    ? "font-semibold text-primary hover:bg-field"
                    : "text-foreground hover:bg-field",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
