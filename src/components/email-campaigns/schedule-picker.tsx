'use client';

import { useState } from 'react';
import { TimeField } from '@/components/ui/date-field';
import { MonthGrid } from '@/components/ui/month-grid';
import { toDateKey } from '@/lib/schedule-date';

interface SchedulePickerProps {
  value: Date | null;
  onChange: (value: Date) => void;
  minDate: Date;
  disabled?: boolean;
}

const timeOf = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Day and time to send a campaign, never earlier than `minDate`. */
export function SchedulePicker({ value, onChange, minDate, disabled }: SchedulePickerProps) {
  const base = value ?? minDate;
  const [month, setMonth] = useState(() => new Date(base.getFullYear(), base.getMonth(), 1));

  function emit(date: string, time: string) {
    const next = new Date(`${date}T${time}`);
    onChange(next < minDate ? new Date(minDate) : next);
  }

  return (
    <div className="w-full max-w-xs space-y-4 rounded-2xl bg-field p-4">
      <MonthGrid
        month={month}
        onMonthChange={setMonth}
        date={value ? toDateKey(value) : null}
        min={toDateKey(minDate)}
        onDateChange={(date) => emit(date, timeOf(base))}
        disabled={disabled}
      />
      <TimeField
        aria-label="Hora do envio"
        value={value ? timeOf(value) : ''}
        onChange={(time) => time && emit(toDateKey(base), time)}
        disabled={disabled || !value}
        className="bg-popover"
      />
    </div>
  );
}
