"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRICING_LABELS, type AutomationCost, type CategoryCost } from "@/lib/whatsapp/usage";
import { cn } from "@/lib/utils";

export interface WhatsAppNumberUsage {
  account_id: string;
  account_name: string;
  coexistence: boolean;
  error?: string;
  phone?: string | null;
  name?: string | null;
  name_status?: string | null;
  new_name_status?: string | null;
  quality?: string | null;
  limit?: number | null;
  unlimited?: boolean;
  reached?: number | null;
  currency?: string;
  pricing_loaded?: boolean;
  categories?: CategoryCost[];
  automations?: AutomationCost[];
  warnings?: string[];
}

interface Loaded {
  query: string;
  numbers: WhatsAppNumberUsage[];
  defaultPeriod: boolean;
  failed: boolean;
}

const count = new Intl.NumberFormat("pt-BR");
const QUALITY: Record<string, string> = { GREEN: "alta", YELLOW: "média", RED: "baixa" };

/** `digits` goes up for the price of one message, which is a few cents. */
function moneyOf(currency: string, digits = 2) {
  const format = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
  return (value: number | null) => (value === null ? "Não informado" : format.format(value));
}

/** Null when Meta told no cost at all. */
function sumCost(items: { cost: number | null }[]): number | null {
  return items.some((item) => item.cost !== null) ? items.reduce((sum, item) => sum + (item.cost ?? 0), 0) : null;
}

function nameState(item: WhatsAppNumberUsage): { text: string; tone: string } {
  if (item.new_name_status === "PENDING_REVIEW") return { text: "Novo nome em análise", tone: "text-amber-600" };
  switch (item.name_status) {
    case "APPROVED":
      return { text: "Nome aprovado", tone: "text-emerald-600" };
    case "PENDING_REVIEW":
      return { text: "Nome em análise", tone: "text-amber-600" };
    case "DECLINED":
      return { text: "Nome recusado", tone: "text-red-600" };
    case "EXPIRED":
      return { text: "Aprovação do nome vencida", tone: "text-red-600" };
    default:
      return { text: "Nome não analisado", tone: "text-amber-600" };
  }
}

/** Limit, spending and name of the connected WhatsApp numbers, in the period of the page. */
export function WhatsAppUsage({ query }: { query: string }) {
  const [result, setResult] = useState<Loaded | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      let next: Loaded = { query, numbers: [], defaultPeriod: false, failed: true };
      try {
        const response = await fetch(`/api/platform-admin/whatsapp?${query}`, { cache: "no-store" });
        if (response.ok) {
          const data = (await response.json()) as { numbers: WhatsAppNumberUsage[]; default_period: boolean };
          next = { query, numbers: data.numbers, defaultPeriod: data.default_period, failed: false };
        }
      } catch {
        // Shown as failed.
      }
      if (active) setResult(next);
    };
    void load();
    return () => {
      active = false;
    };
  }, [query]);

  if (!result || result.query !== query) {
    return (
      <p className="dash-panel flex items-center gap-2 p-5 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> Consultando o WhatsApp na Meta...
      </p>
    );
  }
  if (result.failed) return <p className="dash-panel p-5 text-sm text-red-600">Não foi possível carregar o WhatsApp.</p>;
  return result.numbers.map((item) => (
    <WhatsAppUsageCard key={item.account_id} item={item} defaultPeriod={result.defaultPeriod} />
  ));
}

export function WhatsAppUsageCard({ item, defaultPeriod }: { item: WhatsAppNumberUsage; defaultPeriod: boolean }) {
  const currency = item.currency ?? "BRL";
  const money = moneyOf(currency);
  const unit = moneyOf(currency, 4);
  const categories = item.categories ?? [];
  const automations = item.automations ?? [];
  // Nothing delivered in the period is a known zero, not a missing value.
  const total = item.pricing_loaded && categories.length === 0 ? 0 : sumCost(categories);
  const automated = automations.length === 0 && item.pricing_loaded ? 0 : sumCost(automations);
  const delivered = categories.reduce((sum, category) => sum + category.volume, 0);
  const automatedCount = automations.reduce((sum, row) => sum + row.total, 0);
  const reached = item.reached ?? 0;
  const used = item.limit ? Math.min(100, (reached / item.limit) * 100) : 0;
  const state = nameState(item);
  const quality = item.quality ? QUALITY[item.quality] : undefined;

  return (
    <article className="dash-panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">WhatsApp · {item.account_name}</h2>
          <p className="text-sm text-muted-foreground">
            {[item.name, item.phone].filter(Boolean).join(" · ") || "Número conectado"}
            {defaultPeriod && " · últimos 90 dias"}
          </p>
        </div>
        {!item.error && item.name && <p className={cn("text-sm font-medium", state.tone)}>{state.text}</p>}
      </div>

      {item.error ? (
        <p className="mt-4 text-sm text-red-600">{item.error}</p>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Box
              label="Limite em 24 horas"
              value={
                item.unlimited
                  ? "Sem limite"
                  : item.limit
                    ? `${count.format(reached)} de ${count.format(item.limit)}`
                    : "Não informado"
              }
              note={`Pessoas que receberam modelo pelo CRM${quality ? ` · qualidade ${quality}` : ""}`}
              used={item.limit ? used : undefined}
            />
            <Box
              label="Gasto total no WhatsApp"
              value={money(total)}
              note={item.pricing_loaded ? `${count.format(delivered)} mensagens entregues` : "A Meta não respondeu"}
            />
            <Box
              label="Gasto com automação"
              value={money(automated)}
              note={`${count.format(automatedCount)} mensagens automáticas`}
            />
          </div>

          {categories.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {categories.map((category) => (
                <span key={category.category} className="rounded-full bg-muted px-3 py-1 text-xs text-foreground">
                  {PRICING_LABELS[category.category]}: {count.format(category.volume)} · {money(category.cost)}
                </span>
              ))}
            </div>
          )}

          {automations.length > 0 && (
            <>
              <table className="mt-5 w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="pb-2 text-left font-normal">Automação</th>
                    <th className="pb-2 pl-4 text-right font-normal">Por mensagem</th>
                    <th className="pb-2 pl-4 text-right font-normal">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {automations.map((row) => (
                    <tr key={row.name} className="border-t border-border">
                      <td className="py-2.5 text-foreground">
                        {row.name}
                        <span className="block text-xs text-muted-foreground">
                          {count.format(row.total)} {row.total === 1 ? "mensagem" : "mensagens"}
                        </span>
                      </td>
                      <td className="py-2.5 pl-4 text-right tabular-nums text-foreground">{unit(row.each)}</td>
                      <td className="py-2.5 pl-4 text-right font-medium tabular-nums text-foreground">{money(row.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">
                A Meta cobra por tipo de mensagem. O valor de cada automação é estimado pelo preço médio do tipo no período.
              </p>
            </>
          )}

          {item.name && <NameBlock item={item} name={item.name} />}
          {item.warnings?.map((warning) => (
            <p key={warning} className="mt-3 text-xs text-amber-600">
              {warning}
            </p>
          ))}
        </>
      )}
    </article>
  );
}

function Box({ label, value, note, used }: { label: string; value: string; note: string; used?: number }) {
  return (
    <div className="rounded-xl bg-muted px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value}</p>
      {used !== undefined && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
          <div className={cn("h-full rounded-full", used >= 80 ? "bg-red-500" : "bg-primary")} style={{ width: `${used}%` }} />
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

/** What is missing for customers to see the name instead of the number. */
function NameBlock({ item, name }: { item: WhatsAppNumberUsage; name: string }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    setBusy(true);
    const response = await fetch("/api/platform-admin/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account_id: item.account_id, pin }),
    }).catch(() => null);
    const data = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(false);
    if (!response?.ok) {
      toast.error(data?.error ?? "Não foi possível aplicar o nome.");
      return;
    }
    toast.success("Nome aplicado no WhatsApp");
    setOpen(false);
    setPin("");
  };

  if (item.name_status !== "APPROVED") {
    return (
      <p className="mt-5 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
        {item.name_status === "DECLINED"
          ? `A Meta recusou “${name}”. Ajuste em Gerenciador do WhatsApp › Números de telefone › Perfil.`
          : `Os clientes veem o número até a Meta aprovar “${name}”. Ela analisa o nome quando o limite sobe, e verificar a empresa leva o limite para 2.000.`}
      </p>
    );
  }
  if (item.coexistence) return null;
  return (
    <div className="mt-5 rounded-xl bg-muted px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-muted-foreground">
          Se os clientes ainda veem o número, aplique o nome “{name}”. A Meta dá 14 dias depois da aprovação.
        </p>
        {!open && (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            Aplicar nome
          </Button>
        )}
      </div>
      {open && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void apply();
          }}
        >
          <Input
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="off"
            className="w-60 bg-card"
            aria-label="PIN de 6 números da Meta"
            placeholder="PIN de 6 números da Meta"
          />
          <Button type="submit" disabled={busy || pin.length !== 6}>
            {busy && <LoaderCircle className="size-4 animate-spin" />} Aplicar
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
        </form>
      )}
    </div>
  );
}
