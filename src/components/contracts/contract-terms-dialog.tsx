"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, FileSignature, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AppSelect } from "@/components/ui/app-select";
import type { ContractModel } from "@/lib/contracts/models";
import { addDays, moneyInput, parseMoney, todayIso } from "@/lib/contracts/money";
import { contractSchedule, type ScheduledCharge } from "@/lib/contracts/schedule";
import {
  addMonths,
  BILLING_LABELS,
  BILLING_TYPES,
  formatBrl,
  formatDateBr,
  parseTerms,
  type BillingType,
} from "@/lib/contracts/types";

export interface ContractTermsTarget {
  dealId: string;
  dealTitle: string;
  paidAmount: number | null;
  /** Agreed for later; null = already paid. */
  paymentDueDate: string | null;
}

/**
 * Second step of moving a card to "Pago" when the column has the
 * contract automation on: the deal terms, then the form link.
 */
export function ContractTermsDialog({
  target,
  onClose,
  onStarted,
}: {
  target: ContractTermsTarget | null;
  onClose: () => void;
  onStarted?: (dealId: string) => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        {target && <TermsForm key={target.dealId} target={target} onClose={onClose} onStarted={onStarted} />}
      </DialogContent>
    </Dialog>
  );
}

/** Same value in a row becomes one line: "2ª a 12ª mensalidade". */
function groupCharges(charges: ScheduledCharge[]) {
  const groups: { from: ScheduledCharge; to: ScheduledCharge; count: number }[] = [];
  for (const charge of charges) {
    const last = groups.at(-1);
    if (last && charge.key.startsWith("m") && last.to.key.startsWith("m") && last.to.value === charge.value) {
      last.to = charge;
      last.count++;
    } else {
      groups.push({ from: charge, to: charge, count: 1 });
    }
  }
  return groups;
}

function SchedulePreview({ charges }: { charges: ScheduledCharge[] }) {
  const total = charges.reduce((sum, charge) => sum + charge.value, 0);
  return (
    <div className="rounded-xl bg-muted/60 p-3">
      <p className="text-xs font-semibold text-foreground">O que fica combinado</p>
      <ul className="mt-2 space-y-1.5 text-xs">
        {groupCharges(charges).map(({ from, to, count }) => (
          <li key={from.key} className="flex items-start justify-between gap-3">
            <span className="text-muted-foreground">
              {count > 1 ? `${from.label.split(" ")[0]} a ${to.label}` : from.label}
              {from.due_date === null
                ? ": já pago"
                : count > 1
                  ? `, de ${formatDateBr(from.due_date)} a ${formatDateBr(to.due_date!)}`
                  : `, em ${formatDateBr(from.due_date)}`}
              {from.due_date !== null && !from.asaas && " (você cobra)"}
            </span>
            <span className="shrink-0 font-medium tabular-nums text-foreground">
              {count > 1 && `${count}x `}
              {formatBrl(from.value)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between border-t border-border pt-2 text-xs font-semibold text-foreground">
        <span>Total do contrato</span>
        <span className="tabular-nums">{formatBrl(total)}</span>
      </p>
    </div>
  );
}

function TermsForm({
  target,
  onClose,
  onStarted,
}: {
  target: ContractTermsTarget;
  onClose: () => void;
  onStarted?: (dealId: string) => void;
}) {
  const amount = target.paidAmount;
  const baseDate = target.paymentDueDate ?? todayIso();
  const [models, setModels] = useState<ContractModel[] | null>(null);
  const [modelId, setModelId] = useState("");
  const [monthly, setMonthly] = useState("");
  const [months, setMonths] = useState("12");
  const [firstDue, setFirstDue] = useState(() => addMonths(baseDate, 1));
  const [billing, setBilling] = useState<BillingType>("UNDEFINED");
  const [special, setSpecial] = useState(false);
  const [introCount, setIntroCount] = useState("3");
  const [introValue, setIntroValue] = useState("");
  const [counts, setCounts] = useState(true);
  const [split, setSplit] = useState(false);
  const [partOne, setPartOne] = useState(() => (amount ? moneyInput(Math.round(amount * 50) / 100) : ""));
  const [partTwoDate, setPartTwoDate] = useState(() => addDays(baseDate, 15));
  const [charge, setCharge] = useState(true);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const apply = (model: ContractModel) => {
    const d = model.defaults;
    setModelId(model.id);
    setMonthly(moneyInput(d.monthly_value));
    setMonths(String(d.months));
    setBilling(d.billing_type);
    setSpecial(d.intro !== null);
    setIntroCount(String(d.intro?.count ?? 3));
    setIntroValue(moneyInput(d.intro?.value));
    setSplit(d.split_days !== null);
    setPartTwoDate(addDays(baseDate, d.split_days ?? 15));
    setNotes(d.notes);
  };

  useEffect(() => {
    let alive = true;
    fetch("/api/contracts/models", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { models: [] }))
      .then((data: { models: ContractModel[] }) => {
        if (!alive) return;
        setModels(data.models);
        if (data.models[0]) apply(data.models[0]);
      })
      .catch(() => alive && setModels([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once per opened lead
  }, []);

  const pending = amount !== null && (target.paymentDueDate !== null || split);
  const partTwo = amount !== null ? Math.round((amount - parseMoney(partOne)) * 100) / 100 : NaN;
  const rawTerms = {
    monthly_value: parseMoney(monthly),
    months: Number(months),
    first_due_date: firstDue,
    billing_type: billing,
    intro: special ? { count: Number(introCount), value: parseMoney(introValue) } : null,
    first_payment:
      amount !== null
        ? {
            amount,
            counts_as_first: counts,
            due_date: target.paymentDueDate,
            second: split ? { value: partTwo, due_date: partTwoDate } : null,
            charge,
          }
        : null,
    notes,
  };
  const parsed = parseTerms(rawTerms);

  const submit = async () => {
    if (!parsed.terms) {
      toast.error(parsed.error ?? "Confira os campos.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deal_id: target.dealId, model_id: modelId || null, terms: parsed.terms }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; form_link?: string };
      if (!response.ok || !data.form_link) {
        toast.error(data.error ?? "Não foi possível iniciar o contrato.");
        return;
      }
      setLink(data.form_link);
      onStarted?.(target.dealId);
      toast.success("Contrato iniciado");
    } catch {
      toast.error("Sem conexão. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Formulário do contrato gerado</DialogTitle>
          <DialogDescription>
            Enviamos por e-mail e WhatsApp (quando disponíveis). O link também fica no lead, com o ícone de contrato.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
          <code className="min-w-0 flex-1 truncate text-xs">{link}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void navigator.clipboard.writeText(link);
              toast.success("Link copiado");
            }}
          >
            <Copy className="size-4" /> Copiar
          </Button>
        </div>
        <Button onClick={onClose} className="w-full">
          <Check className="size-4" /> Pronto
        </Button>
      </>
    );
  }

  if (!models) {
    return (
      <>
        <DialogTitle>Condições do contrato</DialogTitle>
        <div className="flex justify-center py-12">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Condições do contrato</DialogTitle>
        <DialogDescription>
          {target.dealTitle}: escolha o que foi fechado e ajuste os números se precisar.
        </DialogDescription>
      </DialogHeader>

      {models.length > 0 && (
        <div className="space-y-1.5">
          <Label>Modelo</Label>
          <AppSelect
            value={modelId}
            onChange={(id) => {
              const model = models.find((item) => item.id === id);
              if (model) apply(model);
            }}
          >
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </AppSelect>
        </div>
      )}

      {amount !== null && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <p className="text-sm font-medium text-foreground">
            Primeiro pagamento: {formatBrl(amount)}
            <span className="font-normal text-muted-foreground">
              {target.paymentDueDate ? `, combinado para ${formatDateBr(target.paymentDueDate)}` : split ? "" : ", já pago"}
            </span>
          </p>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={counts} onCheckedChange={(checked) => setCounts(checked === true)} />
            Este valor já é a 1ª mensalidade
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={split} onCheckedChange={(checked) => setSplit(checked === true)} />
            Dividido em 2x
          </label>
          {split && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ct-part-one">1ª parte (R$)</Label>
                <Input id="ct-part-one" inputMode="decimal" value={partOne} onChange={(e) => setPartOne(e.target.value)} />
                <p className="text-[11px] text-muted-foreground">
                  {target.paymentDueDate ? `Paga em ${formatDateBr(target.paymentDueDate)}` : "Já paga"}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ct-part-two">2ª parte, em</Label>
                <Input id="ct-part-two" type="date" value={partTwoDate} onChange={(e) => setPartTwoDate(e.target.value)} />
                <p className="text-[11px] text-muted-foreground">{partTwo > 0 ? formatBrl(partTwo) : "Confira a 1ª parte"}</p>
              </div>
            </div>
          )}
          {pending && (
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox checked={charge} onCheckedChange={(checked) => setCharge(checked === true)} />
              Cobrar pelo Asaas o que falta deste pagamento
            </label>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ct-monthly">Mensalidade (R$)</Label>
          <Input id="ct-monthly" inputMode="decimal" placeholder="1.600,00" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ct-months">Prazo total (meses)</Label>
          <Input id="ct-months" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ct-first">Vencimento da {amount !== null && counts ? "2ª" : "1ª"} mensalidade</Label>
          <Input id="ct-first" type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />
          <p className="text-[11px] text-muted-foreground">O dia se repete todo mês.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Forma de pagamento</Label>
          <AppSelect value={billing} onChange={(value) => setBilling(value as BillingType)}>
            {BILLING_TYPES.map((type) => (
              <option key={type} value={type}>
                {BILLING_LABELS[type]}
              </option>
            ))}
          </AppSelect>
        </div>
      </div>

      <label className="flex items-center gap-2.5 text-sm">
        <Checkbox checked={special} onCheckedChange={(checked) => setSpecial(checked === true)} />
        Valor diferente nos primeiros meses
      </label>
      {special && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ct-intro-count">Quantos meses</Label>
            <Input id="ct-intro-count" inputMode="numeric" value={introCount} onChange={(e) => setIntroCount(e.target.value.replace(/\D/g, ""))} />
            {amount !== null && counts && <p className="text-[11px] text-muted-foreground">Já contando a 1ª mensalidade.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ct-intro-value">Valor por mês (R$)</Label>
            <Input id="ct-intro-value" inputMode="decimal" placeholder="1.000,00" value={introValue} onChange={(e) => setIntroValue(e.target.value)} />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="ct-notes">Observações no contrato (opcional)</Label>
        <Textarea id="ct-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: inclui 2 campanhas por mês" />
      </div>

      {parsed.terms ? (
        <SchedulePreview charges={contractSchedule(parsed.terms)} />
      ) : (
        <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-800">{parsed.error}</p>
      )}

      <div className="flex gap-2">
        <Button variant="outline" onClick={onClose} className="flex-1">
          Agora não
        </Button>
        <Button onClick={() => void submit()} disabled={busy || !parsed.terms} className="flex-1">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FileSignature className="size-4" />}
          Gerar formulário
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        &quot;Agora não&quot; deixa o lead na coluna sem contrato. O Asaas só cobra depois que você e o cliente assinarem.
      </p>
    </>
  );
}
