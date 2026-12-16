"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface AccountRequest {
  id: string;
  full_name: string;
  email: string;
  company: string;
  phone: string;
  status: "pending" | "approved" | "denied";
  denial_reason: string | null;
  created_at: string;
}

const STATUS: Record<AccountRequest["status"], { label: string; tone: string }> = {
  pending: { label: "Pendente", tone: "bg-amber-100 text-amber-800" },
  approved: { label: "Aprovado", tone: "bg-emerald-100 text-emerald-800" },
  denied: { label: "Negado", tone: "bg-red-100 text-red-800" },
};

function formatDate(value: string) {
  return new Date(value).toLocaleString("pt-BR");
}

export default function AccountRequestsPage() {
  const [requests, setRequests] = useState<AccountRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    setFailed(false);
    try {
      const response = await fetch("/api/platform-admin/account-requests", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setDenied(true);
        return;
      }
      if (!response.ok) {
        setFailed(true);
        return;
      }
      const data = (await response.json()) as { requests: AccountRequest[] };
      setRequests(data.requests);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function decide(requestId: string, action: "approve" | "deny") {
    const confirmation = action === "approve"
      ? "Aprovar este pedido e liberar o acesso ao CRM?"
      : "Negar este pedido de criação de conta?";
    if (!await confirmAction(confirmation)) return;
    setBusyId(requestId);
    try {
      const response = await fetch("/api/platform-admin/account-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error ?? "Não foi possível atualizar o pedido.");
      }
      await loadRequests();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o pedido.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <h2 className="text-lg font-semibold">Pedidos de criação de conta</h2>
          <Button type="button" variant="outline" onClick={() => void loadRequests()} disabled={loading}>
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Atualizar
          </Button>
        </div>

        {denied ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
            <ShieldAlert className="size-8 text-amber-500" />
            <p className="text-sm text-muted-foreground">Esta conta não tem autorização para administrar a plataforma.</p>
          </div>
        ) : failed ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-destructive">Não foi possível carregar os pedidos.</div>
        ) : loading ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 size-4 animate-spin" />Carregando pedidos...
          </div>
        ) : requests.length === 0 ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">Nenhum pedido encontrado.</div>
        ) : (
          <ul className="dash-panel divide-y divide-border">
            {requests.map((request) => (
              <li
                key={request.id}
                className="grid grid-cols-[minmax(0,1fr)] gap-3 p-5 text-sm lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_10rem_12rem] lg:items-center lg:gap-6"
              >
                <div>
                  <p className="truncate font-medium">{request.full_name}</p>
                  <p className="truncate text-xs text-muted-foreground">{request.email}</p>
                </div>
                <div>
                  <p className="truncate">{request.company}</p>
                  <p className="text-xs text-muted-foreground">{request.phone}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-start lg:gap-1">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[request.status].tone}`}>
                    {STATUS[request.status].label}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDate(request.created_at)}</span>
                </div>
                {request.status === "pending" ? (
                  <div className="flex gap-2 lg:justify-end">
                    <Button type="button" disabled={busyId === request.id} onClick={() => void decide(request.id, "approve")}>Aprovar</Button>
                    <Button type="button" variant="outline" disabled={busyId === request.id} onClick={() => void decide(request.id, "deny")}>Negar</Button>
                  </div>
                ) : request.denial_reason ? (
                  <p className="text-xs text-muted-foreground">{request.denial_reason}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
