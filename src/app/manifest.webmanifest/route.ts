import type { MetadataRoute } from "next";

export const dynamic = "force-static";

// A plain route, not the manifest.ts convention: that one links the manifest
// on every page, and public forms would offer the app to leads.
export function GET() {
  const manifest: MetadataRoute.Manifest = {
    id: "/",
    name: "Malybo CRM",
    short_name: "Malybo CRM",
    description: "CRM da Malybo: leads, funil e conversas.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#e20b7f",
    lang: "pt-BR",
    icons: [
      { src: "/app/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/app/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/app/monochrome-512.png", sizes: "512x512", type: "image/png", purpose: "monochrome" },
    ],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
