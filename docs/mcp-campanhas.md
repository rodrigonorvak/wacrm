# MCP de campanhas

Endpoint MCP para um agente externo consultar e gerenciar campanhas do Meta Ads.
Não confundir com o [servidor MCP do CRM](./mcp.md), que cuida de contatos e conversas.

- Endereço: `POST https://crm.malybo.com.br/api/mcp`
- Transporte: MCP por HTTP (JSON-RPC), sem sessão, uma mensagem por chamada
- Autenticação: cabeçalho `Authorization: Bearer <MCP_TOKEN>`. Token no endereço nunca é aceito
- Limite: 60 chamadas por minuto por IP

## Quem tem acesso

Só quem tem o `MCP_TOKEN`. Não existe tela nem permissão de empresa que libere esta função.
O MCP alcança apenas as contas dos portfólios que o administrador mestre conectou na Central.
Contas conectadas pelas empresas no próprio CRM ficam fora, e o login delas só lê.

## Configuração

Na Vercel, projeto `crm-malybo-br`, em Settings → Environment Variables (Production):

| Variável | O que é | Como gerar |
| --- | --- | --- |
| `MCP_TOKEN` | Senha do agente, com pelo menos 32 caracteres | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `MCP_ORCAMENTO_MAX_CENTAVOS` | Maior orçamento aceito, em centavos. Sem ela, nenhum orçamento é aceito | Definir. Exemplo: `10000` = R$ 100,00 |

Depois de criar ou trocar uma variável, publique de novo. Para cortar o acesso do agente, troque o `MCP_TOKEN`.

O teto vale por campanha ou conjunto, tanto no orçamento diário como no vitalício. Não é um limite do gasto total.

Na Meta, as alterações exigem a permissão `ads_management`:

1. No app, em Login do Facebook para Empresas → Configurações, crie uma configuração com `ads_read` e `ads_management`.
2. Cole o número em Configurações → Apps → **Config ID de gestão de anúncios (só a Central)**.
3. Na Central, conecte cada portfólio de novo com um perfil que tenha função no app.

A configuração das empresas (**Config ID de anúncios**) continua só com `ads_read`.

## Chamadas

```bash
export MCP_TOKEN='...'

mcp() {
  curl -sS https://crm.malybo.com.br/api/mcp \
    -H "Authorization: Bearer $MCP_TOKEN" \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}"
}
```

### Consultar

```bash
mcp listar_contas_anuncio '{}'
mcp listar_campanhas '{"conta":"act_123456"}'
mcp listar_conjuntos '{"conta":"act_123456","campanha_id":"120000000001"}'
mcp listar_anuncios '{"conta":"act_123456"}'

# Um item
mcp metricas '{"nivel":"campanha","id":"120000000001","desde":"2026-12-01","ate":"2026-12-18"}'
# Todos do nível que veicularam
mcp metricas '{"nivel":"anuncio","conta":"act_123456","desde":"2026-12-01","ate":"2026-12-18"}'
```

Em `metricas`, a Meta repete o mesmo resultado em vários tipos de `conversoes`. Escolha um tipo, não some.

### Alterar

```bash
mcp pausar '{"nivel":"campanha","id":"120000000001"}'
mcp retomar '{"nivel":"conjunto","id":"120000000002"}'
mcp alterar_orcamento '{"nivel":"campanha","id":"120000000001","valor_centavos":5000}'
```

- `nivel`: `campanha`, `conjunto` ou `anuncio`. O orçamento não existe em `anuncio`.
- `alterar_orcamento` mantém o tipo atual, diário ou vitalício.
- A resposta traz o estado relido na Meta. `alterado: false` indica que já estava assim. `confirmado: false` indica que a releitura não mostrou a mudança.

### Publicar

Só a campanha:

```bash
mcp publicar_campanha '{"conta":"act_123456","nome":"Teste","objetivo":"OUTCOME_LEADS","orcamento_centavos":3000}'
```

Campanha, conjunto e anúncios, com criativos que já existem na conta:

```bash
mcp publicar_campanha '{
  "conta":"act_123456","nome":"Teste","objetivo":"OUTCOME_SALES","orcamento_centavos":3000,
  "conjunto":{
    "nome":"Aberto","otimizacao":"OFFSITE_CONVERSIONS",
    "publico":{"geo_locations":{"countries":["BR"]},"targeting_automation":{"advantage_audience":1}},
    "objeto_promovido":{"pixel_id":"123","custom_event_type":"PURCHASE"}
  },
  "anuncios":[{"nome":"AD 01","criativo_id":"120000000009"}]
}'
```

Tudo nasce pausado. Cada chamada cria uma campanha nova. Se o conjunto ou um anúncio falhar, o erro informa o que já foi criado.

### Agendar

```bash
mcp agendar_acao '{"ferramenta":"pausar","parametros":{"nivel":"campanha","id":"120000000001"},"executar_em":"2026-12-20T04:00:00-03:00","motivo":"CPA acima do teto há 2 dias"}'
mcp listar_agendamentos '{"status":"aguardando_aprovacao"}'
mcp cancelar_agendamento '{"id":"<id do agendamento>"}'
```

**Nada agendado roda sem aprovação.** O pedido nasce `aguardando_aprovacao` e o administrador mestre recebe um aviso no celular.
Ele decide na Central, em Anúncios → Aprovações. Nenhuma ferramenta do MCP aprova, e o banco recusa executar uma linha sem aprovação.

| Status | Significado |
| --- | --- |
| `aguardando_aprovacao` | Ainda não vai rodar |
| `pendente` | Aprovado, espera o horário |
| `executando`, `feito`, `falhou` | Execução |
| `recusado` | O motivo, se houver, vem em `observacao` |
| `expirado` | O horário chegou sem aprovação |
| `cancelado` | Cancelado pelo agente ou pelo administrador |

Aprovado, o pedido não muda: para outro valor ou horário, cancele e peça de novo.
A trava vale para agendamentos. `pausar`, `retomar`, `alterar_orcamento` e `publicar_campanha` chamadas direto executam na hora.

Aceita `pausar`, `retomar`, `alterar_orcamento` e `publicar_campanha`. O servidor verifica a cada minuto, mesmo com o agente desligado.
Uma ação que falha não é repetida. Se passar mais de uma hora do horário marcado, ela não é executada.

## Auditoria

Toda alteração pedida, inclusive as recusadas, fica em `mcp_audit_log`, acessível só pelo servidor:

```sql
SELECT created_at, tool, params, status, affected_id, result, schedule_id
FROM mcp_audit_log ORDER BY created_at DESC LIMIT 20;
```

Uma linha que continua em `started` indica que a resposta se perdeu. Confira o estado na Meta.
