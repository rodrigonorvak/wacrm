import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Contrato Malybo",
  robots: { index: false, follow: false },
};

export default function ContractLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-[#f4f5f7] text-[#16181d]">{children}</div>;
}
