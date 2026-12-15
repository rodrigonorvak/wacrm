"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, FileSignature, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AppSelect } from "@/components/ui/app-select";
import { BILLING_LABELS, BILLING_TYPES, type BillingType } from "@/lib/contracts/types";

function parseMoney(value: string): number {
  const clean = value.replace(/[^\d,.-]/g, "");
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

function nextMonthIso(): string {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date.toISOString().slice(0, 10);
}

export interface ContractTermsTarget {
  dealId: string;
  dealTitle: string;
  paidAmount: number | null;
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
  const [monthly, setMonthly] = useState("");
  const [months, setMonths] = useState("12");
  const [firstDue, setFirstDue] = useState(nextMonthIso);
  const [billing, setBilling] = useState<BillingType>("UNDEFINED");
  const [special, setSpecial] = useState(false);
  const [introCount, setIntroCount] = useState("3");
  const [introValue, setIntroValue] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const reset = () => {
    setMonthly("");
    setMonths("12");
    setFirstDue(nextMonthIso());
    setBilling("UNDEFINED");
    setSpecial(false);
    setIntroCount("3");
    setIntroValue("");
    setNotes("");
    setLink(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const response = await fetch("/api/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deal_id: target.dealId,
          paid_amount: target.paidAmount,
          terms: {
            monthly_value: parseMoney(monthly),
            months: Number(months),
            first_due_date: firstDue,
            billing_type: billing,
            intro: special ? { count: Number(introCount), value: parseMoney(introValue) } : null,
            notes,
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; form_link?: string };
      if (!response.ok || !data.form_link) {
        toast.error(data.error ?? "Não foi possível iniciar o contrato.");
        return;
      }
      setLink(data.form_link);
      onStarted?.(target.dealId);
      toast.success("Contrato iniciado. Link enviado ao lead.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        {link ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="flex size-9 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600">
                  <FileSignature className="size-5" />
                </span>
                Formulário do contrato gerado
              </DialogTitle>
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
            <Button onClick={close} className="w-full">
              <Check className="size-4" /> Pronto
            </Button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Condições do contrato</DialogTitle>
              <DialogDescription>
                {target?.dealTitle}: isto vai para o contrato e, depois das duas assinaturas, para o Asaas.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ct-monthly">Mensalidade (R$)</Label>
                <Input id="ct-monthly" inputMode="decimal" autoFocus placeholder="1.500,00" value={monthly} onChange={(e) => setMonthly(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ct-months">Prazo (meses)</Label>
                <Input id="ct-months" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ct-first">Primeiro vencimento</Label>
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
            <label className="flex items-center gap-2.5 rounded-lg border border-border p-3 text-sm">
              <Checkbox checked={special} onCheckedChange={(checked) => setSpecial(checked === true)} />
              Condições especiais de início (primeiras parcelas diferentes)
            </label>
            {special && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ct-intro-count">Quantas parcelas</Label>
                  <Input id="ct-intro-count" inputMode="numeric" value={introCount} onChange={(e) => setIntroCount(e.target.value.replace(/\D/g, ""))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ct-intro-value">Valor de cada uma (R$)</Label>
                  <Input id="ct-intro-value" inputMode="decimal" placeholder="500,00" value={introValue} onChange={(e) => setIntroValue(e.target.value)} />
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="ct-notes">Observações no contrato (opcional)</Label>
              <Textarea id="ct-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: inclui 2 campanhas por mês" />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={close} className="flex-1">
                Agora não
              </Button>
              <Button onClick={() => void submit()} disabled={busy} className="flex-1">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <FileSignature className="size-4" />}
                Gerar formulário
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              &quot;Agora não&quot; deixa o lead em Pago sem contrato. Os dados só vão para o Asaas depois que você e o cliente assinarem.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
