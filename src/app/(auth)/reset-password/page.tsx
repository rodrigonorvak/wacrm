"use client";

import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { AuthCard, AuthScene } from "@/components/auth/auth-scene";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

const MIN_PASSWORD = 8;

function problem(code: string | undefined): string {
  if (code === "same_password") return "Essa já é a sua senha atual. Escolha outra.";
  if (code === "weak_password") return "Essa senha é fácil de descobrir. Escolha outra.";
  if (code === "reauthentication_needed" || code === "session_not_found") {
    return "O link venceu. Peça um novo em Esqueci minha senha.";
  }
  return "Não foi possível salvar a senha. Tente de novo.";
}

/** Where the "forgot my password" e-mail ends: the link already signed the person in. */
export default function ResetPasswordPage() {
  const [supabase] = useState(() => createClient());
  // undefined while checking; null when the link did not sign anybody in.
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const failed = new URLSearchParams(window.location.search).has("invalid");
    supabase.auth
      .getUser()
      .then(({ data }) => active && setUser(failed ? null : data.user))
      .catch(() => active && setUser(null));
    return () => {
      active = false;
    };
  }, [supabase]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) {
      setError(`Use pelo menos ${MIN_PASSWORD} caracteres.`);
      return;
    }
    if (password !== confirmation) {
      setError("As senhas não são iguais.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(problem(updateError.code));
        setSaving(false);
        return;
      }
    } catch {
      setError(problem(undefined));
      setSaving(false);
      return;
    }
    // Full navigation, as in the login: the server must see the new cookies.
    window.location.href = user?.app_metadata?.platform_collaborator === true ? "/central" : "/dashboard";
  };

  if (user === undefined) {
    return (
      <AuthScene>
        <AuthCard title="Criar nova senha" description="Conferindo o link...">
          <div className="h-12" aria-busy="true" />
        </AuthCard>
      </AuthScene>
    );
  }

  if (!user) {
    return (
      <AuthScene>
        <AuthCard
          title="Este link não vale mais"
          description="Ele pode ter vencido, já ter sido usado ou ter sido aberto em outro navegador. Peça um novo e abra no mesmo aparelho em que pediu."
        >
          <Link
            href="/forgot-password"
            className="auth-cta flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold text-white"
          >
            Pedir novo link
          </Link>
          <Link
            href="/login"
            className="mt-5 block text-center text-sm text-white/70 transition-colors hover:text-white"
          >
            Voltar para o login
          </Link>
        </AuthCard>
      </AuthScene>
    );
  }

  return (
    <AuthScene>
      <AuthCard title="Criar nova senha" description={user.email}>
        <form onSubmit={save} className="flex flex-col gap-4">
          {error && (
            <div role="alert" className="auth-shake rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}
          {(
            [
              ["new-password", "Nova senha", password, setPassword],
              ["confirm-password", "Repita a senha", confirmation, setConfirmation],
            ] as const
          ).map(([id, label, value, change], index) => (
            <div key={id}>
              <Label htmlFor={id} className="mb-1.5 text-sm text-white/85">
                {label}
              </Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/40" />
                <Input
                  id={id}
                  type={visible ? "text" : "password"}
                  autoComplete="new-password"
                  value={value}
                  onChange={(event) => change(event.target.value)}
                  maxLength={72}
                  required
                  className="auth-input h-12 pr-11 pl-10"
                />
                {index === 0 && (
                  <button
                    type="button"
                    onClick={() => setVisible((shown) => !shown)}
                    aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                    className="absolute top-1/2 right-3.5 -translate-y-1/2 text-white/40 transition-colors hover:text-white"
                  >
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                )}
              </div>
            </div>
          ))}
          <Button
            type="submit"
            disabled={saving}
            className="auth-cta mt-2 h-12 w-full rounded-xl text-sm font-semibold text-white"
          >
            {saving ? "Salvando..." : "Salvar e entrar"}
          </Button>
        </form>
      </AuthCard>
    </AuthScene>
  );
}
