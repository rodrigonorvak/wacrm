import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { Inter } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { ThemeProvider } from "@/hooks/use-theme";
import { ThemedToaster } from "@/components/themed-toaster";
import { ConfirmDialogHost } from "@/components/ui/confirm-dialog";
import {
  DEFAULT_THEME,
  STORAGE_KEY,
  THEME_IDS,
} from "@/lib/themes";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "CRM Malybo",
    template: "%s — CRM Malybo",
  },
  description:
    "Organize conversas do WhatsApp, acompanhe contatos e oportunidades e automatize o atendimento em um só lugar.",
  robots: {
    index: false,
    follow: false,
  },
  icons: {
    icon: [{ url: "/icon" }],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  // theme-color is written by hand in <head>: Next would put it back to the
  // light value on every navigation and the phone's status bar would stay
  // light in the dark look.
  colorScheme: "light",
  // Android: the keyboard shrinks the page, so the composer stays above it.
  interactiveWidget: "resizes-content",
};

// Inline boot script applies the saved accent before React hydrates.
//
// Kept dependency-free (no imports, no JSX) — must be a string the
// browser can run as a single <script>. Valid accent ids come from THEME_IDS.
const THEME_BOOT_SCRIPT = `
(function(){
  var d = document.documentElement;
  try {
    var THEME_KEY = ${JSON.stringify(STORAGE_KEY)};
    var THEME_DEFAULT = ${JSON.stringify(DEFAULT_THEME)};
    var THEMES = ${JSON.stringify(THEME_IDS)};
    var savedTheme = localStorage.getItem(THEME_KEY);
    // Violet was the old open-source template default. This CRM's brand
    // is Malybo magenta (rose) — migrate once so login/buttons don't
    // stay purple from a leftover localStorage value.
    if (savedTheme === "violet") {
      savedTheme = THEME_DEFAULT;
      localStorage.setItem(THEME_KEY, THEME_DEFAULT);
    }
    d.dataset.theme = THEMES.indexOf(savedTheme) !== -1 ? savedTheme : THEME_DEFAULT;

    d.dataset.mode = "light";
    localStorage.removeItem("wacrm.mode");

    // Dark look before the first paint, only inside the CRM.
    if (/^\\/(dashboard|pipelines|inbox|contacts|calendar|notifications|monitor|broadcasts|forms|automations|flows|settings|agents|more)(\\/|$)/.test(location.pathname)) {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && key.indexOf("wacrm.glassTheme.") === 0 && key !== "wacrm.glassTheme.admin") {
          var saved = JSON.parse(localStorage.getItem(key)) || {};
          var phone = matchMedia("(max-width: 1023px)").matches;
          var mode = saved.mode || (phone ? "system" : saved.active ? "dark" : "light");
          if (mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)) {
            d.dataset.visual = "glass";
            if (saved.wallpaperCss) d.style.setProperty("--glass-wallpaper", saved.wallpaperCss);
            var meta = document.querySelector('meta[name="theme-color"]');
            if (meta) meta.setAttribute("content", "#0a0a0b");
          }
          break;
        }
      }
    }

  } catch (_e) {
    d.dataset.theme = ${JSON.stringify(DEFAULT_THEME)};
    d.dataset.mode = "light";
  }
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html
      lang={locale}
      data-theme={DEFAULT_THEME}
      data-mode="light"
      className={`${inter.variable} h-full antialiased`}
      // The `theme-boot` script below rewrites `data-theme` on <html>
      // from localStorage before React hydrates, so a saved accent differs
      // from the server-rendered default. suppressHydrationWarning only applies to
      // this element's own attributes, so genuine mismatches in
      // children still surface.
      suppressHydrationWarning
    >
      <head>
        <meta name="theme-color" content="#f0f0f2" suppressHydrationWarning />
        <Script
          id="theme-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      <body className="min-h-full bg-background text-foreground font-sans">
        <NextIntlClientProvider messages={messages} locale={locale}>
          <ThemeProvider>
            {children}
            <ThemedToaster />
            <ConfirmDialogHost />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
