import type { Metadata } from "next";

/**
 * What makes the browser treat a page as "the Malybo CRM app" (install
 * offer, home-screen icon). Only the CRM's own pages use it: public forms
 * and contracts must never offer the app to a lead.
 */
export const APP_METADATA: Metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Malybo CRM", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icon" }],
    apple: [{ url: "/app/apple-touch-icon.png", sizes: "180x180" }],
  },
};
