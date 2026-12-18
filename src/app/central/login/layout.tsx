import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Central Malybo",
  icons: { icon: "/central/icon-192.png", apple: "/central/apple-touch-icon.png" },
  robots: { index: false, follow: false, nocache: true },
};

export default function CentralLoginLayout({ children }: { children: ReactNode }) {
  return children;
}
