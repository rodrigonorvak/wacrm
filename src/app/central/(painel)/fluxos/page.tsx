"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowDown,
  CheckCircle2,
  CircleDashed,
  ClipboardList,
  Copy,
  FileSignature,
  KeyRound,
  Landmark,
  LoaderCircle,
  Mail,
  PenLine,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Wallet,
  XCircle,
} from "lucide-react";
import { useAdminAccess } from "@/components/admin/admin-access";
import { InvitedClients } from "@/components/admin/invited-clients";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { STATUS_LABELS, describeLength, formatBrl, type ContractEvent, type ContractStatus } from "@/lib/contracts/types";

interface AdminContract {
  id: string;
  deal_id: string | null;
  status: ContractStatus;
  lead_name: string;
  model_name: string;
  paid_amount: number | null;
  terms: { monthly_value: number; months: number; open_ended?: boolean; first_due_date: string; intro: { count: number; value: number } | null };
  form_link: string | null;
  client_sign_link: string | null;
  contractor_sign_link: string | null;
  client_signed_at: string | null;
  contractor_signed_at: string | null;
  asaas_customer_id: string | null;
  asaas_subscription_id: string | null;
  access_link: string | null;
  last_error: string | null;
  events: ContractEvent[];
  created_at: string;
}

const FLOW = [
  { icon: Wallet, title: "Card vai para a coluna Pago", text: "Com a automação ligada na coluna. Pede o valor e se foi pago agora ou negociado para depois." },
  { icon: PenLine, title: "Modelo e condições", text: "Você escolhe o modelo fechado e confere a lista de todas as cobranças." },
  { icon: Mail, title: "Link do formulário para o lead", text: "Por e-mail e WhatsApp. Ícone no card e link para copiar no lead." },
  { icon: ClipboardList, title: "Cliente preenche os dados", text: "CPF/CNPJ, nome, endereço. Guardados criptografados, fora do CRM." },
  { icon: FileSignature, title: "Contrato na Autentique", text: "PDF gerado do seu modelo. Links de assinatura para você e o cliente." },
  { icon: CheckCircle2, title: "Os dois assinam", text: "Aviso pelo webhook da Autentique (ou conferência a cada 10 min)." },
  { icon: Landmark, title: "Cobrança no Asaas", text: "Cliente, o que falta do primeiro pagamento e as mensalidades. Aviso no WhatsApp 5 dias antes." },
  { icon: UserPlus, title: "Conta própria do cliente", text: "Criada e aprovada direto, sem passar por Pedidos." },
  { icon: KeyRound, title: "Boas-vindas", text: "E-mail e WhatsApp com o link para criar a senha e o app Android. Dados apagados." },
];

const TONE: Record<ContractStatus, string> = {
  awaiting_form: "bg-amber-100 text-amber-800",
  sending_to_sign: "bg-sky-100 text-sky-800",
  awaiting_signatures: "bg-sky-100 text-sky-800",
  finalizing: "bg-sky-100 text-sky-800",
  completed: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
  canceled: "bg-muted text-muted-foreground",
};

function copy(url: string) {
  void navigator.clipboard.writeText(url);
  toast.success("Link copiado");
}

function LinkButton({ label, url }: { label: string; url: string | null }) {
  if (!url) return null;
  return (
    <button type="button" onClick={() => copy(url)} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-muted">
      <Copy className="size-3.5" /> {label}
    </button>
  );
}

export default function MasterFlowsPage() {
  const { isOwner } = useAdminAccess();
  const [contracts, setContracts] = useState<AdminContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/contracts", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setDenied(true);
        return;
      }
      const data = (await response.json()) as { contracts: AdminContract[] };
      setContracts(data.contracts ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(contract: AdminContract, action: "retry" | "cancel" | "check") {
    if (action === "cancel" && !(await confirmAction({ title: "Cancelar este contrato?", description: "Os dados do cliente guardados são apagados. Nada é cobrado.", confirmLabel: "Cancelar contrato", destructive: true }))) return;
    setBusy(contract.id);
    try {
      const response = await fetch(`/api/contracts/${contract.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json().catch(() => ({}))) as { contract?: AdminContract; error?: string };
      if (!response.ok || !data.contract) {
        toast.error(data.error ?? "Não foi possível.");
        return;
      }
      setContracts((current) => current.map((item) => (item.id === contract.id ? data.contract! : item)));
      toast.success(STATUS_LABELS[data.contract.status]);
    } finally {
      setBusy(null);
    }
  }

  if (denied) {
    return (
      <div className="flex items-center gap-3 dash-panel p-5 text-sm">
        <ShieldAlert className="size-5 text-red-600" /> Esta área não está liberada para você.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">
          Automação de contrato: do card em Pago até o cliente usando o sistema.
          {isOwner && (
            <>
              {" "}Configure em{" "}
              <Link href="/settings?tab=plugins" className="text-primary underline">Configurações › Plugins</Link> (Asaas e Autentique).
            </>
          )}
        </p>
      </div>

      {isOwner && <InvitedClients />}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section className="dash-panel p-5">
          <h2 className="mb-4 text-sm font-semibold text-foreground">Automação de contrato</h2>
          <ol>
            {FLOW.map((step, index) => (
              <Fragment key={step.title}>
                <li className="flex gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <step.icon className="size-4" />
                  </span>
                  <div className="pb-1">
                    <p className="text-sm font-medium text-foreground">
                      <span className="mr-1.5 text-muted-foreground">{index + 1}.</span>
                      {step.title}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">{step.text}</p>
                  </div>
                </li>
                {index < FLOW.length - 1 && (
                  <li aria-hidden className="ml-[13px] py-1 text-muted-foreground">
                    <ArrowDown className="size-3.5" />
                  </li>
                )}
              </Fragment>
            ))}
          </ol>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-header flex items-center justify-between px-5 py-3">
            <h2 className="text-sm font-semibold text-foreground">Contratos</h2>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
            </Button>
          </div>
          {loading && contracts.length === 0 ? (
            <div className="flex justify-center py-12">
              <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : contracts.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-muted-foreground">
              Nenhum contrato ainda. Ligue a automação na coluna Pago do funil e mova um lead para lá.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {contracts.map((contract) => {
                const expanded = open === contract.id;
                return (
                  <li key={contract.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" onClick={() => setOpen(expanded ? null : contract.id)} className="min-w-0 flex-1 text-left">
                        <p className="truncate text-sm font-medium text-foreground">{contract.lead_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {contract.model_name && `${contract.model_name}: `}
                          {formatBrl(contract.terms.monthly_value)}/mês · {describeLength(contract.terms)} ·{" "}
                          {new Date(contract.created_at).toLocaleDateString("pt-BR")}
                        </p>
                      </button>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${TONE[contract.status]}`}>
                        {STATUS_LABELS[contract.status]}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <LinkButton label="Formulário" url={contract.form_link} />
                      <LinkButton label="Assinatura do cliente" url={contract.client_sign_link} />
                      <LinkButton label="Sua assinatura" url={contract.contractor_sign_link} />
                      <LinkButton label="Criar senha (cliente)" url={contract.access_link} />
                      {isOwner && contract.status === "awaiting_signatures" && (
                        <Button size="xs" variant="outline" disabled={busy === contract.id} onClick={() => void act(contract, "check")}>
                          Conferir assinaturas
                        </Button>
                      )}
                      {isOwner && contract.status === "failed" && (
                        <Button size="xs" disabled={busy === contract.id} onClick={() => void act(contract, "retry")}>
                          Tentar de novo
                        </Button>
                      )}
                      {isOwner && !["completed", "canceled"].includes(contract.status) && (
                        <Button size="xs" variant="ghost" disabled={busy === contract.id} onClick={() => void act(contract, "cancel")}>
                          Cancelar
                        </Button>
                      )}
                      {isOwner && contract.deal_id && (
                        <Link href={`/pipelines/${contract.deal_id}`} className="px-1 py-1 text-xs text-primary hover:underline">
                          Abrir lead
                        </Link>
                      )}
                    </div>
                    {contract.last_error && <p className="mt-2 rounded bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{contract.last_error}</p>}
                    {expanded && (
                      <ol className="mt-3 space-y-1.5 border-l-2 border-border pl-3">
                        {contract.events.map((item, index) => (
                          <li key={`${item.at}-${index}`} className="flex items-start gap-2 text-xs">
                            {item.ok ? (
                              <CheckCircle2 className="mt-px size-3.5 shrink-0 text-emerald-600" />
                            ) : item.step.includes("WhatsApp") || item.step.includes("e-mail") ? (
                              <CircleDashed className="mt-px size-3.5 shrink-0 text-amber-600" />
                            ) : (
                              <XCircle className="mt-px size-3.5 shrink-0 text-red-600" />
                            )}
                            <span className="text-foreground">
                              {item.step}
                              {item.detail && <span className="text-muted-foreground"> — {item.detail}</span>}
                              <span className="ml-1.5 text-muted-foreground">{new Date(item.at).toLocaleString("pt-BR")}</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
