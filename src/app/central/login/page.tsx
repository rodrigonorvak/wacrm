"use client";

import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthCard, AuthScene } from "@/components/auth/auth-scene";
import { isCentralAppLaunch } from "@/lib/auth/central";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function CentralLoginPage() {
  return (
    <Suspense fallback={null}>
      <CentralLoginInner />
    </Suspense>
  );
}

/**
 * Login of the Central Malybo, apart from the CRM's. Only the master admin
 * gets in: anyone else is signed out of this attempt and told so.
 */
function CentralLoginInner() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();

    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setError(
        signInError.message === "Invalid login credentials"
          ? "E-mail ou senha incorretos."
          : signInError.message,
      );
      setLoading(false);
      return;
    }

    const response = await fetch("/api/central/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: isCentralAppLaunch(document.referrer, searchParams) }),
    }).catch(() => null);

    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      // Refused: undo this sign-in on this device only.
      if (response?.status === 403) await supabase.auth.signOut({ scope: "local" });
      setError(body?.error ?? "Não foi possível entrar. Tente novamente.");
      setLoading(false);
      return;
    }

    // Full-page navigation so the server sees the new cookies.
    window.location.href = "/central";
  };

  return (
    <AuthScene headline={false}>
      <div className="flex w-full justify-center">
        <AuthCard title="Central Malybo" description="Gestão da Malybo. Acesso restrito à administração.">
          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            {error && (
              <div
                role="alert"
                className="auth-shake rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
              >
                {error}
              </div>
            )}

            <div>
              <Label htmlFor="email" className="mb-1.5 text-sm text-white/85">
                E-mail
              </Label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/40" />
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="seu@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="auth-input h-12 pl-10"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="password" className="mb-1.5 text-sm text-white/85">
                Senha
              </Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/40" />
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Sua senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="auth-input h-12 pr-11 pl-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute top-1/2 right-3.5 -translate-y-1/2 text-white/40 transition-colors hover:text-white"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="auth-cta mt-2 h-12 w-full rounded-xl text-sm font-semibold text-white"
            >
              {loading ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                  Entrando...
                </>
              ) : (
                <>
                  Entrar na Central
                  <ArrowRight className="size-4 transition-transform group-hover/button:translate-x-1" aria-hidden="true" />
                </>
              )}
            </Button>
          </form>
        </AuthCard>
      </div>
    </AuthScene>
  );
}
