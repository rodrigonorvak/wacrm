"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { TimeField } from "@/components/ui/date-field";
import { MonthGrid } from "@/components/ui/month-grid";

interface ScheduleDateTimeFieldsProps {
  month: Date;
  onMonthChange: (month: Date) => void;
  date: string | null;
  onDateChange: (date: string) => void;
  time: string;
  onTimeChange: (time: string) => void;
  disabled?: boolean;
  requireTime?: boolean;
}

/** Calendar on view plus the time, for windows that only ask "when". */
export function ScheduleDateTimeFields({
  month, onMonthChange, date, onDateChange, time, onTimeChange,
  disabled = false, requireTime = false,
}: ScheduleDateTimeFieldsProps) {
  const t = useTranslations("Pipelines.scheduleDialog");
  const timeId = useId();
  return (
    <>
      <MonthGrid month={month} onMonthChange={onMonthChange} date={date} onDateChange={onDateChange} disabled={disabled} />
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={timeId} className="text-sm font-medium">
          {t("time")} {!requireTime && <span className="font-normal text-muted-foreground">{t("optional")}</span>}
        </label>
        <TimeField id={timeId} className="w-40" value={time} onChange={onTimeChange} disabled={disabled} clearable={!requireTime} />
      </div>
    </>
  );
}
