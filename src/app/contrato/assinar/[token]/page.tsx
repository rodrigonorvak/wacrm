import { redirect } from "next/navigation";
import { signRedirect } from "@/lib/contracts/engine";
import { supabaseAdmin } from "@/lib/flows/admin-client";

export const dynamic = "force-dynamic";

/** Button of the WhatsApp templates: opens the contract at Autentique. */
export default async function ContractSignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { url, signed } = await signRedirect(supabaseAdmin(), token);
  if (url) redirect(url);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="text-xs font-bold tracking-[0.12em] text-[#e20b7f]">MALYBO</p>
      <h1 className="mt-3 text-xl font-semibold">{signed ? "Contrato já assinado" : "Contrato indisponível"}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#5b606b]">
        {signed
          ? "Recebemos sua assinatura. Não é necessário fazer mais nada."
          : "Este link não está mais ativo. Em caso de dúvida, responda à mensagem da Malybo no WhatsApp."}
      </p>
    </main>
  );
}
