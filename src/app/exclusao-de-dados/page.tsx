import type { Metadata } from "next";

import { LegalEmail, LegalPage, LegalSection } from "@/components/legal/legal-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findDeletionRequest, type MetaDataRequest } from "@/lib/meta-data-requests";

export const metadata: Metadata = {
  title: "Exclusão de dados",
  description: "Como excluir seus dados do CRM Malybo e acompanhar um pedido.",
  robots: { index: true, follow: true },
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

function RequestState({ request }: Readonly<{ request: MetaDataRequest }>) {
  return request.status === "done" ? (
    <p>
      <strong className="font-medium text-foreground">Exclusão concluída</strong> em{" "}
      {day(request.completed_at ?? request.created_at)}. A autorização e os dados da conexão com a Meta
      foram apagados do CRM Malybo.
    </p>
  ) : (
    <p>
      <strong className="font-medium text-foreground">Pedido em análise</strong>, recebido em{" "}
      {day(request.created_at)}. Vamos localizar os dados e concluir em até 15 dias. Se quiser ajudar,
      escreva para <LegalEmail /> com este código e o nome da sua conta.
    </p>
  );
}

export default async function DataDeletionPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { codigo } = await searchParams;
  const code = typeof codigo === "string" ? codigo.trim().slice(0, 40) : "";
  let request: MetaDataRequest | null = null;
  let failed = false;
  if (code) {
    try {
      request = await findDeletionRequest(code);
    } catch (error) {
      console.error("[meta] deletion lookup failed:", (error as { message?: string })?.message ?? error);
      failed = true;
    }
  }

  return (
    <LegalPage title="Exclusão de dados" path="/exclusao-de-dados">
      <LegalSection title="Acompanhar um pedido">
        <p>Digite o código que a Meta mostrou quando você pediu a exclusão.</p>
        <form className="flex flex-wrap gap-3">
          <Input
            name="codigo"
            defaultValue={code}
            required
            maxLength={40}
            autoComplete="off"
            aria-label="Código do pedido"
            className="min-w-0 flex-1 basis-56 font-mono uppercase"
          />
          <Button type="submit" className="h-11">Consultar</Button>
        </form>
        {code && (
          <div role="status" className="rounded-2xl bg-field px-4 py-3">
            {failed ? (
              <p>Não foi possível consultar agora. Tente de novo em alguns minutos.</p>
            ) : request ? (
              <RequestState request={request} />
            ) : (
              <p>Nenhum pedido com esse código. Confira se digitou os 12 caracteres.</p>
            )}
          </div>
        )}
      </LegalSection>

      <LegalSection title="Se você usa o CRM">
        <ol className="list-decimal space-y-1 pl-5">
          <li>Entre no CRM e abra Configurações, Plugins.</li>
          <li>Escolha Instagram, WhatsApp ou Meta Ads e clique em Desconectar.</li>
        </ol>
        <p>
          A autorização é apagada na hora. As conversas continuam no CRM até a empresa apagar os contatos.
          Para excluir a conta inteira, escreva para <LegalEmail />.
        </p>
      </LegalSection>

      <LegalSection title="Se você removeu o CRM Malybo na Meta">
        <p>
          A Meta nos avisa, e o CRM apaga a autorização e os dados da conexão que reconhecer. Ao pedir a exclusão, você
          recebe um código para acompanhar aqui.
        </p>
      </LegalSection>

      <LegalSection title="Se você conversou com uma empresa que usa o CRM">
        <p>
          Peça a exclusão à própria empresa, que decide sobre essas conversas. Ela pode apagar o seu contato,
          e as conversas saem junto.
        </p>
        <p>
          Se preferir, escreva para <LegalEmail /> com o nome da empresa e o seu telefone ou usuário do
          Instagram. Vamos encaminhar o pedido e responder em até 15 dias.
        </p>
      </LegalSection>

      <LegalSection title="O que pode ser mantido">
        <p>
          Guardamos só o que a lei exige, como registros de acesso e de pagamento, pelo prazo que ela determina.
          O registro do pedido de exclusão também fica, sem o seu identificador na Meta.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
