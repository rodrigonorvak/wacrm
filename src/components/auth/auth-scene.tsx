"use client";

import Image from "next/image";
import type { PointerEvent, ReactNode } from "react";

const LOGO_URL = "https://agencia.malybo.com.br/wp-content/uploads/2026/09/0C1026.png";

// Full-screen dark backdrop shared by the auth pages: slow drifting
// "silk" glows plus flowing ribbons. Everything animates with
// transform/opacity only, so it stays on the compositor and costs
// almost nothing; prefers-reduced-motion freezes it (see globals.css).
export function AuthScene({
  children,
  headline = true,
}: {
  children: ReactNode;
  headline?: boolean;
}) {
  return (
    <div className="auth-scene relative flex min-h-screen overflow-hidden text-white">
      <div aria-hidden className="auth-silk">
        <span className="auth-glow auth-glow-1" />
        <span className="auth-glow auth-glow-2" />
        <span className="auth-glow auth-glow-3" />
        <svg className="auth-ribbons" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="auth-ribbon-a" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ff2e8f" stopOpacity="0" />
              <stop offset="45%" stopColor="#ff2e8f" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#5e0035" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="auth-ribbon-b" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffc2dc" stopOpacity="0" />
              <stop offset="50%" stopColor="#ffc2dc" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#e10073" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g className="auth-ribbon auth-ribbon-1">
            <path d="M-200 620 C 200 380, 520 860, 900 560 S 1500 260, 1700 420" fill="none" stroke="url(#auth-ribbon-a)" strokeWidth="120" />
            <path d="M-200 650 C 200 410, 520 890, 900 590 S 1500 290, 1700 450" fill="none" stroke="#ffc2dc" strokeOpacity="0.18" strokeWidth="2" />
          </g>
          <g className="auth-ribbon auth-ribbon-2">
            <path d="M-100 220 C 300 420, 700 40, 1100 260 S 1500 600, 1640 520" fill="none" stroke="url(#auth-ribbon-b)" strokeWidth="70" />
            <path d="M-100 250 C 300 450, 700 70, 1100 290 S 1500 630, 1640 550" fill="none" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1.5" />
          </g>
        </svg>
        <span className="auth-vignette" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col items-center justify-center gap-12 px-5 py-10 lg:flex-row lg:justify-between lg:px-16">
        {headline && (
          <section className="hidden max-w-xl lg:block">
            <p className="auth-rise text-xs font-semibold tracking-[0.32em] text-white/60 [--rise-delay:80ms]">
              MALYBO CRM
            </p>
            <h1 className="auth-rise mt-6 text-5xl font-semibold leading-[1.08] tracking-tight [--rise-delay:180ms] xl:text-6xl">
              Seu comercial inteiro,
              <span className="auth-gradient-text block">do lead ao fechamento.</span>
            </h1>
            <p className="auth-rise mt-8 text-lg font-medium text-white/90 [--rise-delay:300ms]">
              WhatsApp, funil e equipe no mesmo lugar.
            </p>
            <p className="auth-rise mt-3 max-w-md text-base leading-relaxed text-white/60 [--rise-delay:380ms]">
              Cada conversa vira oportunidade, cada etapa fica visível e nenhum lead esfria sem você saber.
            </p>
          </section>
        )}
        {children}
      </div>
    </div>
  );
}

// Frosted card that holds the auth form, with the Malybo mark on top.
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  // Feeds the cursor position to CSS so the sheen follows the mouse.
  const trackPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  // The entrance animation lives on the wrapper: an element with a
  // filled animation can't take a hover transform of its own.
  return (
    <div className="auth-rise w-full max-w-md [--rise-delay:220ms]">
    <div className="auth-card" onPointerMove={trackPointer}>
      <div className="flex justify-center">
        <Image
          unoptimized
          width={2560}
          height={816}
          priority
          src={LOGO_URL}
          alt="Malybo"
          className="h-8 w-auto object-contain brightness-0 invert"
        />
      </div>
      <h2 className="mt-8 text-2xl font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-1.5 text-sm text-white/60">{description}</p>}
      <div className="mt-7">{children}</div>
      <div className="mt-8 border-t border-white/10 pt-5 text-xs text-white/40">
        © {new Date().getFullYear()} Malybo. Todos os direitos reservados.
      </div>
    </div>
    </div>
  );
}
