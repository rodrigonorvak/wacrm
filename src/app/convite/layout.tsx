import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Convite Malybo",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-[#f4f5f7] text-[#16181d]">{children}</div>;
}
