"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Smartphone } from "lucide-react";

export function AccessForm({ token }: { token: string }) {
  const [info, setInfo] = useState<{ valid: boolean; reason?: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/contracts/access/${token}`, { cache: "no-store" })
      .then((response) => response.json())
      .then(setInfo)
      .catch(() => setInfo({ valid: false, reason: "Link inválido." }));
  }, [token]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    if (password !== confirm) return setError("As senhas não são iguais.");
    setBusy(true);
    try {
      const response = await fetch(`/api/contracts/access/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; email?: string };
      if (!response.ok) return setError(data.error ?? "Não foi possível salvar.");
      setEmail(data.email ?? "");
    } finally {
      setBusy(false);
    }
  };

  const card = "mx-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-[0_10px_40px_rgb(15_23_42_/_6%)] sm:p-8";
  const input =
    "h-12 w-full rounded-xl border border-[#dfe2e7] bg-white px-3.5 text-[16px] outline-none focus:border-[#e20b7f] focus:ring-4 focus:ring-[#e20b7f]/10";

  if (!info) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-[#e20b7f]" />
      </main>
    );
  }

  if (email !== null) {
    return (
      <main className="flex min-h-dvh items-center px-4 py-10">
        <div className={`${card} text-center`}>
          <CheckCircle2 className="mx-auto size-12 text-emerald-500" />
          <h1 className="mt-4 text-xl font-bold">Conta criada!</h1>
          <p className="mt-2 text-[15px] text-[#5b606a]">Seu login é {email || "o seu e-mail"} com a senha que você acabou de criar.</p>
          <Link href="/login" className="mt-6 flex h-12 items-center justify-center rounded-2xl bg-[#e20b7f] font-semibold text-white">
            Entrar no sistema
          </Link>
          <a href="/app/malybo-crm.apk" className="mt-3 flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#f4f5f7] font-semibold text-[#16181d]">
            <Smartphone className="size-5" /> Baixar o app para Android
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh items-center px-4 py-10">
      {info.valid ? (
        <form onSubmit={submit} className={card}>
          <p className="text-xs font-bold tracking-[0.14em] text-[#e20b7f]">MALYBO</p>
          <h1 className="mt-2 text-2xl font-bold">Crie sua senha</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#5b606a]">
            Seu acesso ao sistema de gestão de marketing da Malybo, para acompanhar atendimentos, anúncios e vendas.
          </p>
          <div className="mt-6 space-y-4">
            <input className={input} type="password" placeholder="Nova senha (mínimo 8 caracteres)" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            <input className={input} type="password" placeholder="Repita a senha" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </div>
          {error && <p className="mt-4 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#e20b7f] font-semibold text-white disabled:opacity-60">
            {busy && <Loader2 className="size-5 animate-spin" />} Criar minha conta
          </button>
        </form>
      ) : (
        <div className={`${card} text-center`}>
          <h1 className="text-xl font-bold">Não foi possível usar este link</h1>
          <p className="mt-2 text-[15px] text-[#5b606a]">{info.reason}</p>
          <Link href="/login" className="mt-6 flex h-12 items-center justify-center rounded-2xl bg-[#e20b7f] font-semibold text-white">
            Ir para o login
          </Link>
        </div>
      )}
    </main>
  );
}
