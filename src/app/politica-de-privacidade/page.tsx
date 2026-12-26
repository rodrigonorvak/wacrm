import type { Metadata } from "next";

import { LegalEmail, LegalLink, LegalPage, LegalSection } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description: "Política de Privacidade do CRM Malybo.",
  robots: {
    index: true,
    follow: true,
  },
};

export default function PrivacyPolicyPage() {
  return (
    <LegalPage title="Política de Privacidade" path="/politica-de-privacidade" updated="26 de dezembro de 2026">
      <LegalSection title="1. Quem somos">
        <p>
          Esta Política de Privacidade explica como o CRM Malybo
          trata dados pessoais. O serviço é operado por Rodrigo Raimundo de
          Lima, inscrito no CNPJ sob o nº 66.570.915/0001-40, doravante
          denominado “Malybo”.
        </p>
        <p>
          Para assuntos relacionados a privacidade e proteção de dados,
          entre em contato pelo e-mail{" "}
          <LegalEmail />.
        </p>
      </LegalSection>

      <LegalSection title="2. Papéis no tratamento de dados">
        <p>
          Para dados inseridos no CRM por empresas clientes, incluindo
          dados de contatos, conversas, oportunidades e campanhas, cada
          cliente atua como controlador e define as finalidades do
          tratamento. Nesses casos, a Malybo atua como operadora, tratando
          os dados em nome e conforme as instruções do cliente.
        </p>
        <p>
          A Malybo atua como controladora dos dados necessários para criar,
          administrar e proteger as contas de seus próprios usuários, tais
          como dados cadastrais, de acesso, suporte e faturamento, quando
          aplicável.
        </p>
      </LegalSection>

      <LegalSection title="3. Dados que podemos tratar">
        <p>Conforme a forma de uso do serviço, podemos tratar:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>nome, e-mail, telefone e informações de perfil de usuários;</li>
          <li>credenciais de autenticação e registros de acesso;</li>
          <li>
            dados de contatos, negócios, mensagens e campos cadastrados
            pelos clientes no CRM;
          </li>
          <li>
            registros de campanhas de e-mail, incluindo o aceite do SMTP e
            solicitações de carregamento de imagens usadas para estimar
            aberturas;
          </li>
          <li>
            informações técnicas, como endereço IP, navegador, dispositivo,
            data e hora de acesso;
          </li>
          <li>solicitações enviadas ao suporte e configurações do serviço.</li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Dados recebidos da Meta">
        <p>
          O CRM só acessa contas do Instagram, do WhatsApp e do Meta Ads que a
          própria empresa conecta e autoriza na janela da Meta. Nunca pedimos
          nem guardamos a senha dessas contas.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong className="font-medium text-foreground">Instagram:</strong> identificador e nome
            de usuário da conta conectada; mensagens, reações e arquivos do
            Direct; comentários nas publicações e nas transmissões ao vivo; nome, nome de
            usuário e identificador de quem falou com a empresa; e se essa
            pessoa segue a conta, quando uma automação usa essa informação.
            Serve para a equipe ler e responder em um só lugar e para as
            automações que a empresa criar.
          </li>
          <li>
            <strong className="font-medium text-foreground">WhatsApp:</strong> número conectado,
            contatos, mensagens, arquivos e situação da entrega. Serve para o
            atendimento e para as automações da empresa.
          </li>
          <li>
            <strong className="font-medium text-foreground">Meta Ads:</strong> contas de anúncios
            liberadas, campanhas, anúncios, valores investidos e resultados.
            Serve para mostrar o desempenho à empresa. A conexão feita pela
            empresa no CRM é usada só para leitura.
          </li>
        </ul>
        <p>
          Não vendemos esses dados e não os usamos para montar perfis para
          anúncios de terceiros. Os dados de uma empresa não são mostrados a
          outra.
        </p>
      </LegalSection>

      <LegalSection title="5. Finalidades e bases legais">
        <p>
          Tratamos dados pessoais para fornecer, autenticar, manter e
          melhorar o CRM; atender solicitações de suporte; prevenir fraudes
          e incidentes de segurança; cumprir obrigações legais e
          regulatórias; e exercer direitos em processos administrativos ou
          judiciais.
        </p>
        <p>
          As bases legais aplicáveis podem incluir execução de contrato,
          cumprimento de obrigação legal ou regulatória, exercício regular
          de direitos, legítimo interesse e consentimento, quando
          necessário.
        </p>
      </LegalSection>

      <LegalSection title="6. Compartilhamento de dados">
        <p>
          Podemos compartilhar dados com provedores necessários para a
          operação do serviço, tais como hospedagem, banco de dados,
          autenticação, comunicação e suporte. Esses fornecedores recebem
          apenas os dados necessários para suas atividades e devem adotar
          medidas de proteção compatíveis.
        </p>
        <p>
          Quando a empresa liga os recursos de inteligência artificial, o
          conteúdo necessário para gerar a resposta é enviado ao provedor
          configurado por ela, como OpenAI ou Anthropic.
        </p>
        <p>
          Quando a empresa liga o envio de conversões, dados do contato e do
          negócio, como e-mail, telefone e valor da compra, são enviados à Meta
          para medir o resultado dos anúncios dessa empresa.
        </p>
        <p>
          Também poderemos compartilhar dados quando exigido por lei, por
          autoridade competente ou para proteger direitos, segurança e
          integridade da Malybo, de seus clientes e usuários.
        </p>
      </LegalSection>

      <LegalSection title="7. Armazenamento, retenção e segurança">
        <p>
          Adotamos medidas técnicas e organizacionais razoáveis para
          proteger os dados contra acessos não autorizados, perda,
          alteração, divulgação ou destruição indevida. Nenhum sistema é
          totalmente infalível; por isso, usuários e clientes também devem
          manter suas credenciais protegidas e limitar o acesso às contas.
        </p>
        <p>
          Os dados são mantidos pelo período necessário para atender às
          finalidades descritas nesta política, às instruções do cliente
          controlador e às obrigações legais aplicáveis. Após esse período,
          poderão ser excluídos ou anonimizados, salvo hipótese legal de
          retenção.
        </p>
        <p>
          As autorizações de acesso às contas da Meta ficam guardadas de forma
          criptografada e são apagadas quando a empresa desconecta a conta.
        </p>
      </LegalSection>

      <LegalSection title="8. Direitos dos titulares">
        <p>
          Nos termos da Lei Geral de Proteção de Dados Pessoais (LGPD), os
          titulares podem solicitar confirmação da existência de
          tratamento, acesso, correção, anonimização, bloqueio, eliminação,
          portabilidade, informação sobre compartilhamentos e revisão de
          decisões automatizadas, quando aplicável.
        </p>
        <p>
          Quando a Malybo atuar como operadora, solicitações relacionadas a
          dados de contatos e conversas devem ser direcionadas inicialmente
          ao cliente que os inseriu no CRM, pois ele é o controlador
          responsável pelas decisões sobre esses dados.
        </p>
      </LegalSection>

      <LegalSection title="9. Como desconectar e excluir dados">
        <p>
          A empresa pode desconectar Instagram, WhatsApp e Meta Ads quando
          quiser, em Configurações, Plugins. Também pode remover o CRM Malybo
          nas configurações da própria conta na Meta.
        </p>
        <p>
          Qualquer pessoa pode pedir a exclusão dos seus dados. O passo a passo
          e a consulta do pedido estão na página{" "}
          <LegalLink href="/exclusao-de-dados">Exclusão de dados</LegalLink>.
        </p>
      </LegalSection>

      <LegalSection title="10. Alterações nesta política">
        <p>
          Esta política poderá ser atualizada para refletir mudanças no
          serviço, na legislação ou nas práticas de tratamento de dados. A
          versão vigente estará sempre disponível nesta página, com a data
          da última atualização.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
