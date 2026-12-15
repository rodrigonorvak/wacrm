"use client";

import { HandCoins } from "lucide-react";
import { Input } from "@/components/ui/input";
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
  const option = (active: boolean) =>
    cn(
      "h-10 rounded-lg text-sm font-medium transition-colors",
      active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
    );
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Situação do pagamento">
        <button type="button" aria-pressed={!negotiated} className={option(!negotiated)} onClick={() => onChange(null)}>
          Pago agora
        </button>
        <button
          type="button"
          aria-pressed={negotiated}
          className={option(negotiated)}
          onClick={() => onChange(dueDate ?? addDays(todayIso(), 10))}
        >
          Foi negociado
        </button>
      </div>
      {negotiated && (
        <div className="grid gap-1.5">
          <Label htmlFor="payment-due-date">Paga em</Label>
          <Input
            id="payment-due-date"
            type="date"
            min={todayIso()}
            value={dueDate}
            onChange={(event) => onChange(event.target.value)}
          />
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
