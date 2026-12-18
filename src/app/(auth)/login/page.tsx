"use client";

import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AuthCard, AuthScene } from "@/components/auth/auth-scene";
import { isAppLaunch, rememberAppLogin } from "@/lib/auth/app-login";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender the chrome
// (background, card frame) while the form hydrates with the query
// string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get("invite");
  const t = useTranslations("LoginPage");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(() => searchParams.get("error"));
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    if (isAppLaunch(document.referrer, searchParams)) rememberAppLogin(data.user.id);

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const destination = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : data.user.app_metadata?.platform_collaborator === true
        ? "/central"
        : "/dashboard";
    window.location.href = destination;
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);

    const next = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : isAppLaunch(document.referrer, searchParams)
        ? "/dashboard?app=1"
        : "/dashboard";
    const redirectTo = new URL("/auth/callback", window.location.origin);
    redirectTo.searchParams.set("next", next);

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo.toString(),
      },
    });

    if (error) {
      setError(error.message);
      setLoading(false);
    }
  };

  return (
    <AuthScene>
      <AuthCard
        title={inviteToken ? t("titleAccept") : "Entrar"}
        description={inviteToken ? t("descAccept") : "Acesse o seu painel comercial."}
      >
            <form onSubmit={handleLogin} className="flex flex-col gap-4">
              {error && (
                <div className="auth-shake rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  {error}
                </div>
              )}

              <div>
                <Label htmlFor="email" className="mb-1.5 text-sm text-white/85">
                  {t("emailLabel")}
                </Label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/40" />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder={t("emailPlaceholder")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="auth-input h-12 pl-10"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="password" className="mb-1.5 text-sm text-white/85">
                  {t("passwordLabel")}
                </Label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/40" />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder={t("passwordPlaceholder")}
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
                    {t("signingIn")}
                  </>
                ) : (
                  <>
                    {t("signIn")}
                    <ArrowRight className="size-4 transition-transform group-hover/button:translate-x-1" aria-hidden="true" />
                  </>
                )}
              </Button>

              <Link
                href="/forgot-password"
                className="mx-auto text-sm text-white/70 transition-colors hover:text-white"
              >
                Esqueci minha senha
              </Link>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-white/35">
              <span className="h-px flex-1 bg-white/10" />
              ou
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => void handleGoogleLogin()}
              className="h-12 w-full rounded-xl border-white/15 bg-white/5 text-sm text-white hover:bg-white/10 hover:text-white"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4">
                <path fill="#4285F4" d="M21.805 10.045h-9.78v4.01h5.625c-.243 1.29-.974 2.385-2.073 3.12v2.59h3.35c1.96-1.805 3.093-4.462 3.093-7.62 0-.72-.065-1.415-.215-2.1Z" />
                <path fill="#34A853" d="M12.025 24c2.8 0 5.145-.925 6.86-2.505l-3.35-2.59c-.925.62-2.105.985-3.51.985-2.7 0-4.99-1.825-5.81-4.28H2.75v2.675A10.365 10.365 0 0 0 12.025 24Z" />
                <path fill="#FBBC05" d="M6.215 15.61a6.23 6.23 0 0 1-.325-1.985c0-.69.12-1.36.325-1.985V8.965H2.75A11.99 11.99 0 0 0 1.48 13.625c0 1.68.405 3.27 1.27 4.66l3.465-2.675Z" />
                <path fill="#EA4335" d="M12.025 7.36c1.525 0 2.895.525 3.97 1.555l2.975-2.975C17.165 4.26 14.82 3.3 12.025 3.3A10.365 10.365 0 0 0 2.75 8.965l3.465 2.675c.82-2.455 3.11-4.28 5.81-4.28Z" />
              </svg>
              Continuar com Google
            </Button>

            <p className="mt-6 text-center text-sm text-white/55">
              {t("noAccount")}{" "}
              <Link
                href={inviteToken ? `/signup?invite=${encodeURIComponent(inviteToken)}` : "/signup"}
                className="font-medium text-[#ff5ca8] transition-colors hover:text-white"
              >
                {t("createAccount")}
              </Link>
            </p>
      </AuthCard>
    </AuthScene>
  );
}
