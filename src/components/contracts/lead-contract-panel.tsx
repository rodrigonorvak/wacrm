"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Copy, FileSignature, RefreshCw } from "lucide-react";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { whatsappShareUrl } from "./contract-terms-dialog";
import { STATUS_LABELS, describeLength, formatBrl, type ContractStatus, type ContractTerms } from "@/lib/contracts/types";
import { cn } from "@/lib/utils";

interface LeadContract {
  id: string;
  status: ContractStatus;
  paid_amount: number | null;
  model_name: string;
  asaas_subscription_id: string | null;
  terms: ContractTerms;
  form_link: string | null;
  client_sign_link: string | null;
  contractor_sign_link: string | null;
  client_signed_at: string | null;
  contractor_signed_at: string | null;
  access_link: string | null;
  last_error: string | null;
}

const TONE: Record<ContractStatus, string> = {
  awaiting_form: "bg-amber-500/10 text-amber-700",
  sending_to_sign: "bg-sky-500/10 text-sky-700",
  awaiting_signatures: "bg-sky-500/10 text-sky-700",
  finalizing: "bg-sky-500/10 text-sky-700",
  completed: "bg-emerald-500/10 text-emerald-700",
  failed: "bg-red-500/10 text-red-700",
  canceled: "bg-muted text-muted-foreground",
};

function CopyRow({ label, url }: { label: string; url: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="truncate text-xs text-foreground">{url}</p>
      </div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(url);
          toast.success("Link copiado");
        }}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Copiar ${label}`}
      >
        <Copy className="size-4" />
      </button>
    </div>
  );
}

/** Lead page: contract status and links (master only). */
export function LeadContractPanel({ dealId, refreshKey = 0 }: { dealId: string; refreshKey?: number }) {
  const [contract, setContract] = useState<LeadContract | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/contracts?deal_id=${dealId}`, { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { contracts: LeadContract[] };
    setContract(data.contracts.find((item) => item.status !== "canceled") ?? null);
  }, [dealId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/refresh
    void load();
  }, [load, refreshKey]);

  if (!contract) return null;
  const { goal } = contract.terms;
  const current = goal && !goal.reached_at ? goal.value : contract.terms.monthly_value;

  const reachGoal = async () => {
    if (!goal) return;
    const ok = await confirmAction({
      title: "A meta foi atingida?",
      description: `${goal.text}. O Asaas passa a cobrar ${formatBrl(contract.terms.monthly_value)} por mês, inclusive nas cobranças que ainda vão vencer.`,
      confirmLabel: "Sim, mudar o valor",
    });
    if (!ok) return;
    const response = await fetch(`/api/contracts/${contract.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "goal" }),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) toast.error(data.error ?? "Não foi possível mudar o valor.");
    else toast.success("Mensalidade atualizada no Asaas");
    await load();
  };

  return (
    <section className="rounded-2xl border border-indigo-500/20 bg-white p-4 shadow-[0_8px_24px_rgb(15_23_42_/_4%)]">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600">
          <FileSignature className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">Contrato</p>
          <p className="text-xs text-muted-foreground">
            {contract.model_name && `${contract.model_name}: `}
            {formatBrl(current)}/mês · {describeLength(contract.terms)}
          </p>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", TONE[contract.status])}>
          {STATUS_LABELS[contract.status]}
        </span>
        <button type="button" onClick={() => void load()} aria-label="Atualizar" className="text-muted-foreground hover:text-foreground">
          <RefreshCw className="size-4" />
        </button>
      </div>
      <div className="mt-3 space-y-2.5 border-t border-border pt-3">
        {contract.form_link && (
          <>
            <CopyRow label="Formulário do cliente" url={contract.form_link} />
            <a
              href={whatsappShareUrl(contract.form_link)}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs font-medium text-primary hover:underline"
            >
              Enviar pelo meu WhatsApp
            </a>
          </>
        )}
        {goal && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 p-2.5">
            <p className="text-xs text-foreground">
              {goal.reached_at
                ? `Meta atingida: ${goal.text}`
                : `Meta: ${goal.text}. Depois, ${formatBrl(contract.terms.monthly_value)}/mês`}
            </p>
            {!goal.reached_at && contract.status === "completed" && contract.asaas_subscription_id && (
              <button type="button" onClick={() => void reachGoal()} className="text-xs font-semibold text-primary hover:underline">
                Meta atingida
              </button>
            )}
          </div>
        )}
        {contract.client_sign_link && (
          <CopyRow label={`Assinatura do cliente${contract.client_signed_at ? " (assinou)" : ""}`} url={contract.client_sign_link} />
        )}
        {contract.contractor_sign_link && (
          <CopyRow label={`Sua assinatura${contract.contractor_signed_at ? " (assinou)" : ""}`} url={contract.contractor_sign_link} />
        )}
        {contract.access_link && <CopyRow label="Link para o cliente criar a senha" url={contract.access_link} />}
        {contract.last_error && <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-700">{contract.last_error}</p>}
        <Link href="/admin/fluxos" className="inline-block text-xs font-medium text-primary hover:underline">
          Ver o fluxo completo
        </Link>
      </div>
    </section>
  );
}
