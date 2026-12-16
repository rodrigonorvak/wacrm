"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, LockKeyhole } from "lucide-react";

type State = "loading" | "open" | "done" | "expired" | "invalid" | "sent";

interface Prefill {
  name: string;
  email: string;
  phone: string;
}

const EMPTY = {
  person_type: "PF" as "PF" | "PJ",
  name: "",
  document: "",
  rg: "",
  legal_rep_name: "",
  legal_rep_cpf: "",
  birth_date: "",
  email: "",
  phone: "",
  postal_code: "",
  address: "",
  address_number: "",
  complement: "",
  province: "",
  city: "",
  state: "",
};

function maskDocument(value: string, type: "PF" | "PJ"): string {
  const d = value.replace(/\D/g, "").slice(0, type === "PJ" ? 14 : 11);
  if (type === "PJ") {
    return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
  }
  return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function maskDate(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");
}

function maskPhone(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 10) return d.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? "block sm:col-span-2" : "block"}>
      <span className="mb-1.5 block text-[13px] font-medium text-[#4b5059]">{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  "h-12 w-full rounded-xl border border-[#dfe2e7] bg-white px-3.5 text-[16px] text-[#16181d] outline-none transition focus:border-[#e20b7f] focus:ring-4 focus:ring-[#e20b7f]/10";

export function ContractForm({ token }: { token: string }) {
  const [state, setState] = useState<State>("loading");
  const [contractor, setContractor] = useState("Malybo");
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/contracts/form/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { state?: State; contractor?: string; prefill?: Prefill };
        if (!alive) return;
        setState(data.state ?? "invalid");
        if (data.contractor) setContractor(data.contractor);
        if (data.prefill) {
          const prefill = data.prefill;
          setForm((current) => ({
            ...current,
            name: prefill.name ?? "",
            email: prefill.email ?? "",
            phone: maskPhone((prefill.phone ?? "").replace(/^55(?=\d{10,11}$)/, "")),
          }));
        }
      })
      .catch(() => alive && setState("invalid"));
    return () => {
      alive = false;
    };
  }, [token]);

  const set = (field: keyof typeof EMPTY, value: string) => setForm((current) => ({ ...current, [field]: value }));

  const lookupCep = async (cep: string) => {
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) return;
    try {
      const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = (await response.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (data.erro) return;
      setForm((current) => ({
        ...current,
        address: current.address || data.logradouro || "",
        province: current.province || data.bairro || "",
        city: data.localidade || current.city,
        state: data.uf || current.state,
      }));
    } catch {
      // Typed by hand then.
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/contracts/form/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, phone: `55${form.phone.replace(/\D/g, "")}` }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Não foi possível enviar.");
        return;
      }
      setState("sent");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setBusy(false);
    }
  };

  const card = "mx-auto w-full max-w-xl rounded-3xl bg-white p-6 shadow-[0_10px_40px_rgb(15_23_42_/_6%)] sm:p-8";

  if (state === "loading") {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-[#e20b7f]" />
      </main>
    );
  }

  if (state !== "open") {
    const messages: Record<string, { title: string; text: string }> = {
      sent: {
        title: "Pronto, recebemos seus dados!",
        text: "Em instantes você recebe o contrato para assinar no seu e-mail (e no WhatsApp). Depois que as duas partes assinarem, enviamos o seu acesso ao sistema.",
      },
      done: { title: "Este formulário já foi enviado", text: "O contrato está a caminho do seu e-mail para assinatura." },
      expired: { title: "Este link expirou", text: "Fale com a gente para receber um novo link." },
      invalid: { title: "Link inválido", text: "Confira se o endereço foi copiado inteiro." },
    };
    const message = messages[state] ?? messages.invalid;
    return (
      <main className="flex min-h-dvh items-center px-4 py-10">
        <div className={`${card} text-center`}>
          <CheckCircle2 className={`mx-auto size-12 ${state === "sent" || state === "done" ? "text-emerald-500" : "text-[#b0b4bb]"}`} />
          <h1 className="mt-4 text-xl font-bold">{message.title}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#5b606a]">{message.text}</p>
        </div>
      </main>
    );
  }

  const pj = form.person_type === "PJ";

  return (
    <main className="px-4 py-8 sm:py-14">
      <form onSubmit={submit} className={card}>
        <p className="text-xs font-bold tracking-[0.14em] text-[#e20b7f]">MALYBO</p>
        <h1 className="mt-2 text-2xl font-bold leading-tight">Dados para o seu contrato</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-[#5b606a]">
          Preencha uma única vez. Com isso geramos o contrato com {contractor} e mandamos para você assinar.
        </p>
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-[#f4f5f7] px-3 py-2.5 text-[13px] text-[#5b606a]">
          <LockKeyhole className="size-4 shrink-0 text-[#e20b7f]" />
          Seus dados são enviados com segurança e guardados criptografados só até o contrato ser assinado. A data de nascimento fica no seu cadastro para comunicações da Malybo.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2 rounded-2xl bg-[#f4f5f7] p-1">
          {(["PF", "PJ"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setForm((current) => ({ ...current, person_type: type, document: "" }))}
              className={`h-11 rounded-xl text-[15px] font-semibold transition ${form.person_type === type ? "bg-white text-[#16181d] shadow-sm" : "text-[#6b7079]"}`}
            >
              {type === "PF" ? "Pessoa física" : "Empresa (CNPJ)"}
            </button>
          ))}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label={pj ? "Razão social" : "Nome completo"} wide>
            <input className={inputClass} value={form.name} onChange={(e) => set("name", e.target.value)} autoComplete={pj ? "organization" : "name"} required />
          </Field>
          <Field label={pj ? "CNPJ" : "CPF"} wide={!pj}>
            <input className={inputClass} inputMode="numeric" value={form.document} onChange={(e) => set("document", maskDocument(e.target.value, form.person_type))} required />
          </Field>
          {pj && (
            <>
              <Field label="Responsável legal">
                <input className={inputClass} value={form.legal_rep_name} onChange={(e) => set("legal_rep_name", e.target.value)} autoComplete="name" required />
              </Field>
              <Field label="CPF do responsável" wide>
                <input className={inputClass} inputMode="numeric" value={form.legal_rep_cpf} onChange={(e) => set("legal_rep_cpf", maskDocument(e.target.value, "PF"))} required />
              </Field>
            </>
          )}
          <Field label={pj ? "RG do responsável (opcional)" : "RG (opcional)"} wide>
            <input className={inputClass} value={form.rg} maxLength={40} onChange={(e) => set("rg", e.target.value)} placeholder="Número e órgão emissor" />
          </Field>
          <Field label={pj ? "Data de nascimento do responsável" : "Data de nascimento"} wide>
            <input
              className={inputClass}
              inputMode="numeric"
              placeholder="dd/mm/aaaa"
              pattern="\d{2}/\d{2}/\d{4}"
              title="Use dia, mês e ano: 31/12/1990"
              value={form.birth_date}
              onChange={(e) => set("birth_date", maskDate(e.target.value))}
              required
            />
          </Field>
          <Field label="E-mail (onde você vai assinar e receber o acesso)" wide>
            <input className={inputClass} type="email" value={form.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" required />
          </Field>
          <Field label="WhatsApp com DDD" wide>
            <input className={inputClass} inputMode="tel" value={form.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} autoComplete="tel-national" required />
          </Field>
          <Field label="CEP">
            <input
              className={inputClass}
              inputMode="numeric"
              value={form.postal_code}
              onChange={(e) => {
                const value = e.target.value.replace(/\D/g, "").slice(0, 8);
                set("postal_code", value.replace(/(\d{5})(\d)/, "$1-$2"));
                if (value.length === 8) void lookupCep(value);
              }}
              autoComplete="postal-code"
              required
            />
          </Field>
          <Field label="Número">
            <input className={inputClass} value={form.address_number} onChange={(e) => set("address_number", e.target.value)} required />
          </Field>
          <Field label="Endereço" wide>
            <input className={inputClass} value={form.address} onChange={(e) => set("address", e.target.value)} autoComplete="address-line1" required />
          </Field>
          <Field label="Complemento">
            <input className={inputClass} value={form.complement} onChange={(e) => set("complement", e.target.value)} />
          </Field>
          <Field label="Bairro">
            <input className={inputClass} value={form.province} onChange={(e) => set("province", e.target.value)} />
          </Field>
          <Field label="Cidade">
            <input className={inputClass} value={form.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" required />
          </Field>
          <Field label="UF">
            <input className={inputClass} value={form.state} maxLength={2} onChange={(e) => set("state", e.target.value.toUpperCase())} autoComplete="address-level1" required />
          </Field>
        </div>

        {error && <p className="mt-5 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="mt-6 flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#e20b7f] py-3.5 text-[16px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
        >
          {busy && <Loader2 className="size-5 animate-spin" />}
          {busy ? "Gerando seu contrato…" : "Enviar e gerar meu contrato"}
        </button>
      </form>
    </main>
  );
}
