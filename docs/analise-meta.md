# Pedido de análise na Meta

Textos prontos para o app do CRM. Os campos vão em inglês. Nenhuma senha fica neste arquivo.

## Antes de enviar

- [x] Páginas de privacidade, termos e exclusão no ar em crm.malybo.com.br
- [x] Endereços trocados no app (Configurações do app → Básico)
- [x] Permissões do Instagram adicionadas ao pedido
- [x] Uma chamada real de cada permissão nos últimos 30 dias (o painel leva até 2 dias para contar)
- [x] Conta de teste do CRM criada para a Meta, sem dados de clientes
- [x] Vídeos com legenda em inglês, um para o Instagram e um para anúncios

## Endereços

| Campo | Endereço |
| --- | --- |
| Privacy Policy URL | https://crm.malybo.com.br/politica-de-privacidade |
| Terms of Service URL | https://crm.malybo.com.br/politica-de-servico |
| Data deletion callback | https://crm.malybo.com.br/api/meta/data-deletion |
| Deauthorize callback | https://crm.malybo.com.br/api/meta/deauthorize |
| Website | https://crm.malybo.com.br/ |

## Permissões

### instagram_basic

> CRM Malybo is a customer service platform used by companies to talk to their own customers. When a company administrator connects an Instagram professional account, we read the account ID and username. We show the connected username on the Plugins screen, so the administrator can confirm the right account was connected, and we use the ID to deliver each conversation to the right company. When the administrator builds a comment automation, we also list the account's own posts so they can choose one. We do not read accounts that were not granted to us.

### instagram_manage_messages

> Companies receive many Direct messages and need several people to answer them. With this permission, messages sent by customers to the connected account appear in the shared Inbox of CRM Malybo, where a team member reads and replies. Companies can also create automated replies that start only after the customer writes, comments or taps a button. Replies follow the standard messaging window: outside of it, the CRM does not send. Without this permission the Inbox cannot receive or answer Instagram conversations.

### instagram_manage_comments

> Customers often ask for information in the comments of a post. The company chooses one of its own posts and the words to look for. When someone writes a comment with one of those words, CRM Malybo publishes the public reply written by the company and sends one private reply to that person with the requested information. We only read and reply to comments on media owned by the connected account. Without this permission the comment automation cannot see the comment or answer it.

### ads_read

> Companies want to see whether their campaigns bring customers. After an administrator connects Meta Ads and chooses one ad account, the Ads screen of CRM Malybo shows spend, reach, link clicks, leads and conversations for the selected period, in total and per campaign. The company connection is read only: it does not create, edit or spend.

### business_management

> CRM Malybo serves many companies, each with its own business portfolio. During Facebook Login for Business the administrator chooses which portfolio and which assets to share. We use this permission to identify the portfolio behind the connection and to reach only the ad accounts shared by it. We do not change the portfolio, its people or its assets.

### Marketing API Access Tier

> We request the higher tier because each connected company loads its own ad account insights on the Ads screen. All calls are read requests for campaigns and insights of ad accounts that the company shared with us.

## Reviewer instructions

> 1. Open https://crm.malybo.com.br/login and sign in with the test account provided in this form.
> 2. Click **Configurações** (Settings) in the left menu, then **Plugins**.
> 3. Instagram: open **Instagram**, click **Conectar Instagram** (Connect Instagram), sign in and choose a professional account. The connected username is shown on the screen.
> 4. Send a Direct message to that account from another Instagram account. Open **Caixa de entrada** (Inbox) in the left menu, open the conversation, type a reply in the message field and send it.
> 5. Comments: open **Fluxos** (Flows), then **Instagram**, and open the flow named "Comentário prompt". Comment the word "prompt" on the selected post. In about one minute the public reply and the Direct message arrive.
> 6. Ads: go back to **Configurações**, **Plugins**, open **Meta Ads** and click **Conectar Meta Ads** (Connect Meta Ads). Choose an ad account in **Conta de anúncios** (Ad account).
> 7. Open **Campanhas** (Campaigns), **Anúncios** (Ads), to see the results. The period buttons change the numbers.

## Pontos a conferir no painel

- A documentação lista `pages_show_list` e `pages_read_engagement` como dependências de `instagram_manage_comments`. O CRM não usa nenhuma das duas. Ver se o painel exige as duas ao adicionar a permissão. Se exigir, avisar antes de enviar.
- `ads_management` fica fora do pedido. Só a Central usa, com as contas da própria Malybo.
- O número que a Meta manda na exclusão de dados ainda não foi visto em um caso real. Se não bater com o da conexão, o pedido aparece em Configurações → Apps para ser resolvido à mão.

## Registro do pedido (31/12/2026)

- business_management retirada do pedido: o CRM não usa e a tela de permissão não a mostra.
- Pedido final: instagram_manage_messages, instagram_manage_comments, instagram_basic, ads_read e Marketing API Access Tier.
- Concordâncias marcadas: as cinco acima e a renovação de whatsapp_business_messaging, whatsapp_business_management e public_profile.
- Fornecedores com acesso aos dados: de "Não" para "Sim". Supabase e Vercel (Brasil e EUA), OpenAI (os 29 países da lista pública dela) e Anthropic (EUA, Austrália, Canadá e África do Sul; a empresa cita também Europa e Ásia sem dizer os países).
- Instruções ao analista reescritas para o crm.malybo.com.br. Senha digitada pelo dono.
- Enviado em 31/12/2026, com aceite dos Termos da Plataforma e das Políticas do Desenvolvedor pelo dono. Status: Análise em andamento, prazo da Meta de até 20 dias (cerca de 20/01/2027).
