"use client";

import Script from "next/script";
import { useEffect, useRef } from "react";
import { FormRunner, fontHref } from "@/components/forms/form-runner";
import type { FormAnswers } from "@/lib/forms/answers";
import type { PublicForm as PublicFormData } from "@/lib/forms/load-public";
import { resolveTheme } from "@/lib/forms/types";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

function readCookie(name: string): string | undefined {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

function collectTracking() {
  const params = new URLSearchParams(window.location.search);
  const tracking: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"]) {
    const value = params.get(key);
    if (value) tracking[key] = value;
  }
  if (document.referrer) tracking.referrer = document.referrer;
  tracking.landing = window.location.href.split("#")[0];
  const fbp = readCookie("_fbp");
  if (fbp) tracking.fbp = fbp;
  // A new ad click in the address wins over the cookie of an older one.
  const fbcCookie = readCookie("_fbc");
  const fbc =
    tracking.fbclid && !fbcCookie?.endsWith(`.${tracking.fbclid}`)
      ? `fb.1.${Date.now()}.${tracking.fbclid}`
      : fbcCookie;
  if (fbc) tracking.fbc = fbc;
  return tracking;
}

export function PublicForm({ form, embedded }: { form: PublicFormData; embedded?: boolean }) {
  const theme = resolveTheme(form.theme);
  const href = fontHref(theme.font);
  const usesPixel = !!form.settings.pixelId && (form.settings.metaMode === "pixel" || form.settings.metaMode === "both");
  const trackingRef = useRef<Record<string, string>>({});

  useEffect(() => {
    trackingRef.current = collectTracking();
  }, []);

  const onSubmit = async (answers: FormAnswers) => {
    // Re-read: the Pixel sets _fbp after the page loads.
    // Everything else stays as it was on arrival (the click time is in fbc).
    const tracking = { ...collectTracking(), ...trackingRef.current };
    const response = await fetch(`/api/forms/${form.slug}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers, tracking }),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string; fieldId?: string; metaEventId?: string | null };
    if (!response.ok) return { ok: false, error: data.error, fieldId: data.fieldId };
    if (usesPixel && window.fbq) {
      window.fbq("track", "Lead", {}, data.metaEventId ? { eventID: data.metaEventId } : undefined);
    }
    return { ok: true };
  };

  if (form.settings.closed) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-8 text-center" style={{ backgroundColor: theme.backgroundColor, color: theme.questionColor }}>
        <div>
          <h1 className="text-2xl font-semibold">{form.title}</h1>
          <p className="mt-2 opacity-70">{form.settings.closedMessage || "Este formulário não está recebendo respostas no momento."}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {href && <link rel="stylesheet" href={href} />}
      {usesPixel && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(form.settings.pixelId)});fbq('track','PageView');`}
        </Script>
      )}
      <FormRunner fields={form.fields} theme={form.theme} settings={form.settings} onSubmit={onSubmit} embedded={embedded} />
    </>
  );
}
