"use client";

import { HandCoins } from "lucide-react";
import { DateField } from "@/components/ui/date-field";
import { Segmented } from "@/components/ui/segmented";
import { Label } from "@/components/ui/label";
import { addDays, todayIso } from "@/lib/contracts/money";
import { formatDateBr } from "@/lib/contracts/types";
import { cn } from "@/lib/utils";

/** Sale popup: paid now, or agreed for a later date (null = paid now). */
export function PaymentAgreement({
  dueDate,
  onChange,
}: {
  dueDate: string | null;
  onChange: (dueDate: string | null) => void;
}) {
  const negotiated = dueDate !== null;
  return (
    <div className="grid gap-3">
      <Segmented
        aria-label="Situação do pagamento"
        value={negotiated ? "later" : "now"}
        onChange={(next) => onChange(next === "now" ? null : (dueDate ?? addDays(todayIso(), 10)))}
        options={[
          { value: "now", label: "Pago agora" },
          { value: "later", label: "Foi negociado" },
        ]}
      />
      {negotiated && (
        <div className="grid gap-1.5">
          <Label htmlFor="payment-due-date">Paga em</Label>
          <DateField id="payment-due-date" min={todayIso()} value={dueDate} onChange={onChange} />
          <p className="text-xs text-muted-foreground">O valor já conta como venda na campanha.</p>
        </div>
      )}
    </div>
  );
}

/** "Negociado, paga em 25/12" (turns red once the date has passed). */
export function PaymentDueBadge({ dueDate, className }: { dueDate: string; className?: string }) {
  const late = dueDate < todayIso();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        late ? "bg-red-500/10 text-red-700" : "bg-amber-500/15 text-amber-800",
        className,
      )}
    >
      <HandCoins className="size-3.5 shrink-0" />
      Negociado, {late ? "venceu" : "paga"} em {formatDateBr(dueDate).slice(0, 5)}
    </span>
  );
}
