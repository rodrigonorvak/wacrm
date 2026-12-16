# PRD: Anúncios e gestores no painel mestre

Responder ao dono sempre em pt-BR, curto. Branch `crm-malybo-br`, publicação em crm.malybo.com.br.

## Objetivo

O painel mestre (`/admin`) é o bastidor da empresa. Ele precisa:

1. Mostrar todas as contas de anúncios (CAs) que a empresa gerencia, uma por uma ou todas juntas, no estilo da UTMify.
2. Ter um mapa visual onde o dono arrasta contas (círculos) para gestores de tráfego.
3. Permitir criar colaboradores do painel mestre, cada um com acesso só ao que o dono escolher.
4. Ser tão bonito e rápido quanto o CRM, inclusive no celular.

Só leitura. Criar, pausar ou editar campanha fica para depois.

## Quem vê o quê

| Pessoa | Vê |
|---|---|
| Dono (`super_admin`) | Tudo, e é o único que cria colaboradores e distribui contas |
| Gestor de tráfego (colaborador) | Só as CAs atribuídas a ele, mesmo sem acesso a elas na Meta (o CRM lê com a conexão da empresa) |
| Cliente comum do CRM | Só a própria conexão, em `/broadcasts/ads`, como hoje |

## Fase 1: todas as campanhas

Aba **Anúncios** em `/admin/anuncios`.

- **Conexões:** o dono conecta um ou mais portfólios da Meta (o login empresarial libera um portfólio por vez, por isso "Conectar outro portfólio"). Entram também as CAs que os clientes conectaram no CRM deles. A mesma CA aparece uma vez só.
- **Níveis em abas:** Contas, Campanhas, Conjuntos, Anúncios. Marcar linhas em um nível filtra o seguinte.
- **Filtros:** nome, status, período, conta de anúncios, empresa e gestor. Padrão: todas as contas, hoje.
- **Colunas:** status, nome, conta, orçamento, gasto, alcance, impressões, cliques no link, CTR, CPM, conversas, leads, custo por lead, compras, faturamento, ROAS.
- **Linha de totais:** por moeda, nunca somando moedas diferentes nem alcance. Custo por resultado só com gasto do que gerou aquele resultado.
- **Só o que rodou:** por padrão, itens com gasto no período; opção de mostrar todos.
- **Atualizar:** botão, hora da última atualização, e aviso por conta que falhar sem derrubar as outras.
- **Celular:** cada linha vira cartão com gasto, resultado e custo; filtros em folha inferior.

Ficam de fora lucro, margem, taxas e despesas da UTMify: dependem de vendas e custos que o CRM não tem. Não mostrar colunas vazias.

## Fase 2: colaboradores

- Em `/admin/users`, "Novo colaborador": nome, e-mail, função (Gestor de tráfego ou Personalizado) e as áreas liberadas.
- Áreas: Resultados, Usuários, Scripts, Avisos, Pedidos, Fluxos, Anúncios. Gestor de tráfego nasce só com Anúncios.
- Entra pelo mesmo login e cai direto na primeira área liberada. O menu mostra só o que pode.
- Desativar corta o acesso na hora. Não dá para rebaixar ou remover o último dono.
- Permissões checadas no servidor em toda rota; esconder botão não conta como bloqueio.

## Fase 3: mapa de responsabilidades

Aba **Mapa** em `/admin/anuncios/mapa`, só para o dono.

- Cada CA é um círculo com profundidade (esfera com brilho e sombra, feita em CSS) com nome, gasto do período e cor de status. Tamanho conforme o gasto, com mínimo legível.
- Cada gestor é uma área maior com foto, nome, número de contas e gasto total. Há uma área "Sem gestor".
- Arrastar a esfera para um gestor troca a responsabilidade na hora, com "Desfazer". Seleção múltipla para mover várias.
- Com 100 contas precisa continuar legível: busca, zoom e agrupamento dentro da área do gestor.
- Sem arrastar também funciona: tocar na conta abre "Passar para…" (celular, teclado). Respeitar movimento reduzido.
- Fica o histórico de quem passou, de quem, para quem e quando.

## Fase 4: visual do painel mestre

- Refazer a casca (`src/app/admin/layout.tsx`, hoje com cara de WordPress) com as classes do CRM: `dash-panel`, `dash-panel-header`, `MetricCard`, tipografia e magenta da Malybo.
- Todas as abas em 375px sem rolagem lateral da página; barra inferior no celular.
- Aplicativo móvel: fora deste PRD.

## Dados (migração 104)

- `platform_ads_connections`: id, business_id único, business_name, platform_app_id, access_token_enc, connected_by, datas.
- `platform_ad_accounts`: ad_account_id (PK, `act_…`), name, currency, status, origem (`platform_connection_id` ou `account_id` do cliente), manager_user_id, last_synced_at.
- `platform_ad_account_history`: ad_account_id, from_user_id, to_user_id, changed_by, changed_at.
- `platform_admins`: aceitar role `collaborator`, e coluna `areas text[]`.
- RLS ligada e sem políticas em todas as tabelas novas; acesso só pelo servidor, como em `meta_ads_connections`. Tokens cifrados com `encrypt`.

## O que já existe (reusar)

- `src/lib/meta-ads.ts`: cliente Graph, `listAdAccounts` (com leitura das contas marcadas), `loadAdsReport`, `toMetrics`, `parseRange`.
- `src/lib/facebook-sdk.ts` e `src/components/ads/meta-ads-connection.tsx`: botão de conectar.
- `src/app/api/integrations/meta-ads/*`: rotas por cliente. `platform_meta_apps.ads_config_id` já preenchido.
- `src/lib/auth/platform-admin.ts`: papéis `super_admin | support | billing`; rotas em `src/app/api/platform-admin/*`.
- `@dnd-kit/core` e `recharts` já instalados. Não adicionar biblioteca 3D.

## Regras técnicas

- Ler `node_modules/next/dist/docs/` antes de usar API do Next.
- Uma chamada de `insights` por CA e nível (`level=campaign|adset|ad`), até 5 contas em paralelo, cache de 5 minutos por conta, nível e período. Carregar conjuntos e anúncios só ao abrir a aba.
- O servidor filtra as CAs pelo gestor antes de chamar a Meta.
- Colaborador nunca recebe acesso de suporte às contas dos clientes, nem ao conteúdo deles.
- Avisar no cartão de conexão do cliente que a administração da plataforma também vê os números.
- Nunca alterar o app da Meta 1092561497107904 (compartilhado com o CRM integrado), nem a branch `main`.
- Repositório público: nenhum segredo ou dado de cliente no código.
- `npm run dev` e `build` reescrevem `AGENTS.md`: restaurar antes do commit. Nunca incluir `.claude/`.
- Testes: 4 falhas antigas são conhecidas (`floating-scheduled-actions` 2, `email/automation-history` 2).

## Pronto quando

1. Todas as CAs aparecem juntas e separadas, nos 4 níveis, com os números iguais aos do Gerenciador de Anúncios no mesmo período.
2. Um gestor de teste vê só as contas dele; chamar a API com outra conta devolve 403.
3. Arrastar uma conta muda na hora o que o gestor vê, e o histórico registra.
4. Conferido em 375px e 1440px, claro e escuro, com 0, 1 e 100 contas.
5. Testes, tipos e compilação ok, e publicado.

## Depende do dono

- Conectar a Meta uma vez em cada portfólio. Até lá, as telas usam dados de exemplo só nos testes, nunca em produção.
- Para clientes de fora conectarem a própria Meta: acesso avançado de `ads_read` no App Review.

## Ordem e gasto

Uma fase por vez, na ordem 1, 2, 3, 4, com uma publicação por fase. Sem subagentes. Ler só os arquivos citados aqui.
