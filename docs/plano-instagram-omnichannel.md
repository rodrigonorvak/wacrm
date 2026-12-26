# Instagram, Messenger e Inbox omnichannel: diagnóstico e plano

Data: 25/12/2026. Situação: **aguardando aprovação**. Nenhum código foi escrito.

Fontes: uso real do ManyChat (conta conectada ao Instagram da Malybo, plano gratuito), código da branch `crm-malybo-br`, painel do app da Meta (somente leitura) e documentação oficial da Meta.

## 1. Conclusões principais

1. **O app atual da Meta serve.** O CRM MALYBO WPP aceita adicionar Instagram e Messenger. Não é preciso criar outro. Hoje ele só tem WhatsApp e API de Marketing.
2. **Dá para verificar seguidor oficialmente, com uma condição.** A Meta informa se a pessoa segue a conta (`is_user_follow_business`), mas só depois que ela interage na DM. Só comentar não basta.
3. **O gatilho de comentários depende da análise da Meta.** Os avisos em tempo real de comentários exigem acesso avançado, mesmo para a conta da própria Malybo.
4. **O motor atual precisa evoluir antes do Instagram.** Ele só envia por WhatsApp, não tem espera e altera execuções em andamento quando alguém edita o fluxo.
5. **Há um risco no WhatsApp hoje.** Depois que um atendente assume, uma palavra-chave do cliente pode iniciar um fluxo no meio do atendimento.

## 2. Inventário do ManyChat

### Grupo 1: reproduzível por completo

| Área | Funções |
|---|---|
| Editor | Canvas com arrastar, conectar, zoom, organização automática, desfazer/refazer, notas, painel lateral por tipo de bloco, aviso de bloco incompleto, nome livre, salvamento automático, prévia de celular |
| Organização | Pastas, busca, duplicar, renomear, lixeira, rascunho/ativo/pausado, execuções, taxa de clique, histórico de versões |
| Criação | Do zero, por modelo ou por assistente em um formulário único (publicação, palavra, resposta pública, DM, link) |
| Lógica | Condição com "todas/qualquer" e vários "senão, se"; divisão aleatória por porcentagem; espera por duração ou data, com faixa de horário |
| Coleta de dados | Texto, e-mail, telefone, número, data, URL, imagem, múltipla escolha; validação, tentativas, tempo limite e saída para quem não responde |
| Ações | Tags, campos, iniciar outro fluxo, pausar automações do contato, abrir/fechar/atribuir conversa, notificar equipe, requisição externa |
| Gatilhos internos | Novo contato, tag aplicada/removida, campo alterado, data atingida |
| Inbox | Aberta/encerrada/todas, não lidas, ordem, canal, filtros por condição, lembretes, etiquetas, respostas prontas, ações em massa |
| Atendimento | Pausa das automações quando um humano responde (30 min por padrão), reabertura com o mesmo atendente, distribuição automática, visibilidade por agente |

### Grupo 2: possível com adaptação

| Função | Adaptação |
|---|---|
| "Siga para receber o link" | Comentário → DM privada com botão → a pessoa toca → o CRM consulta se ela segue. Se a consulta falhar, segue por um caminho próprio, sem fingir verificação |
| Primeira DM após comentário | Texto e botões. Mídia só depois que a pessoa responder |
| Espera longa | Antes de cada envio o motor confere a janela. O padrão sugerido é 23 h |
| Sequências | Permitidas dentro da janela. No WhatsApp, fora dela, usam modelo aprovado |
| Lista de opções no Instagram | Vira respostas rápidas ou botões, pois a lista é do WhatsApp |

### Grupo 3: depende de permissão ou limite da Meta

| Função | Dependência |
|---|---|
| Comentários em post, Reel, anúncio e live | Acesso avançado a `instagram_manage_comments`; conta pública |
| DM, resposta a Story, menção em Story, botões | `instagram_manage_messages`; acesso avançado para clientes |
| Resposta privada a comentário | Uma por comentário, em até 7 dias; em live, só durante a transmissão |
| Conversa automática | Janela de 24 h após a interação; até 7 dias para quem veio de anúncio |
| Resposta humana até 7 dias | Recurso Human Agent, com análise própria; proibido para automação |
| Menu principal e perguntas iniciais | API oficial; entram após o núcleo |
| Messenger | Página do Facebook e permissões próprias |

### Grupo 4: não será prometido

| Função | Motivo |
|---|---|
| Descobrir se segue só porque comentou | A Meta exige interação prévia na DM |
| DM automática para novo seguidor | O ManyChat oferece como BETA e diz usar a API oficial, mas não há evento de novo seguidor na lista pública de webhooks da Meta. Só entra se a Meta liberar ou documentar |
| Iniciar DM com quem nunca interagiu | Proibido |
| Mensagem em grupo do Instagram | Sem suporte na API |

### Grupo 5: onde podemos ser melhores

- Atendimento, funil e automação no mesmo lugar: o fluxo pode mover o negócio de etapa.
- Bloco informa antes de publicar o que não funciona no canal escolhido.
- Registro de cada execução com o motivo exato da falha.
- Contato único reunindo Instagram, Messenger e WhatsApp, com união confirmada por uma pessoa.
- Modelos para escolas: matrícula, visita, bolsa e lista de espera.

**Limites desta auditoria:** não abri conversas reais, porque isso as marcaria como lidas; por isso o painel do contato no ManyChat não foi examinado por dentro. Etapa de IA, outros canais e o detalhe dos gatilhos de Story, live e link de referência foram vistos só no menu.

## 3. App da Meta

| Item | Situação |
|---|---|
| Modo e empresa | Publicado; BM 01 Agência verificada |
| Produtos | WhatsApp e API de Marketing |
| Aprovado em 09/11/2026 | `whatsapp_business_messaging`, `whatsapp_business_management`, `public_profile` |
| Solicitação em rascunho, não enviada | `ads_read`, `ads_management`, `business_management`, `pages_show_list`, `pages_read_engagement`, Marketing API Access Tier |
| Configurações de login | WABA, Anúncios, Gestão de anúncios Central |
| Redirecionamento OAuth | Apenas `https://crm.malybo.com.br/` |
| Webhook padrão do WhatsApp | Aponta para `crm.integrado.malybo.com.br`. **Não será alterado** |
| Exclusão de dados e desautorização | **Vazios**; precisam ser preenchidos |
| Privacidade e termos | Hospedados em `crm.integrado.malybo.com.br`; precisam citar Instagram e Messenger |

### Login recomendado: Login Unificado

A Meta o recomenda para novas integrações e lança recursos novos só nele. O cliente entra com Instagram ou Facebook, sem precisar de Página. O token pertence à empresa e continua válido se a pessoa sair.

Contrapartida: o cliente precisa de um **portfólio empresarial** e de conta profissional. A tela de conexão explicará isso antes do login.

### Mudanças no app, cada uma só com sua confirmação

1. Adicionar o caso de uso Instagram (e depois Messenger).
2. Criar uma configuração de login só para Instagram, sem permissões de anúncio.
3. Cadastrar a nova URL de retorno, mantendo a atual.
4. Cadastrar o webhook do Instagram em endereço próprio.
5. Preencher as URLs de desautorização e exclusão de dados.
6. Enviar para análise.

A análise olha o app inteiro. Antes do envio, será preciso decidir se a solicitação de anúncios em rascunho vai junto ou é retirada.

## 4. CRM: o que muda

| Hoje | Problema | Mudança |
|---|---|---|
| Uma conversa por contato (`account_id, contact_id`) | Mistura canais | Uma conversa por contato, canal e conexão |
| Contato identificado por telefone | Instagram não informa telefone | Tabela de identidades por canal |
| Envio só por WhatsApp | Sem outros canais | Um adaptador por canal, com lista do que cada um suporta |
| Blocos lidos ao vivo do banco | Editar altera quem está no meio do fluxo | Versão publicada e imutável; cada execução fica na sua |
| Sem espera | Não há "aguardar e continuar" | Fila com retomada |
| 3 gatilhos | Faltam comentário, Story etc. | Gatilhos múltiplos por fluxo |
| Condição única | Sem combinações | "Todas/qualquer" e "senão, se" |
| Atendente responde e a execução termina | Não retoma, e outra pode começar | Pausa por contato, com tempo e motivo |

O acesso à tabela de conversas aparece em 28 arquivos. Todos serão revisados quando a regra de unicidade mudar.

## 5. Arquitetura

```
Meta ─► webhook do canal ─► confere assinatura ─► grava evento bruto (sem duplicar) ─► 200 OK
                                                        │
                                              fila por empresa
                                                        │
                        normaliza ─► contato/identidade ─► conversa/Inbox ─► motor de fluxos
                                                                                   │
                                                        fila de envio ─► adaptador do canal ─► Meta
```

### Banco (migrações novas, somente aditivas no início)

- `channel_connections`: empresa, canal, conta externa, token criptografado, permissões, validade, status, último erro. Acesso só pelo servidor. Uma conta externa ativa pertence a uma única empresa.
- `contact_channel_identities`: contato, conexão, ID externo, usuário, última interação, fim da janela.
- `channel_events`: evento recebido, chave única, tentativas, erro. Conteúdo bruto apagado após prazo curto.
- `flow_versions`: retrato publicado do fluxo.
- `flow_triggers`: canal, conexão, tipo e regras.
- `flow_jobs`: esperas, tempos limite e envios, com trava e novas tentativas.
- `conversations` e `messages`: ganham `channel` e `connection_id`. O que existe vira `whatsapp`.
- `flow_runs`: ganha versão, conversa e pausa.

### Segurança

- Assinatura obrigatória em todo webhook. A empresa é definida pela conta que recebeu o evento, nunca por dado informado no conteúdo.
- Tokens com a criptografia já usada no projeto, sem envio ao navegador nem a registros.
- RLS nas tabelas e checagem de empresa e papel no servidor.
- Desconectar cancela a assinatura, revoga e apaga o token.
- Requisição externa do fluxo bloqueia endereços internos.
- Exclusão de dados e auditoria de conexão, publicação e remoção.

### Motor

- Identificador único por execução; cada evento e envio só é processado uma vez.
- Falha temporária tenta de novo com intervalo crescente. Falha definitiva para e aparece no histórico. **Se não for possível saber se um envio saiu, não reenvia sozinho.**
- Limites de passos, de mensagens e de execuções por contato e por empresa.
- Fila acionada por `pg_cron`, já usado no projeto, e disparo imediato quando o evento chega. Não encontrei no código quem aciona hoje `/api/flows/cron` e `/api/automations/cron`; isso será conferido em produção.

### Automação e atendimento humano

- Atendente respondeu: automação pausa para aquela conversa (30 min por padrão, ajustável por empresa).
- Conversa atribuída a uma pessoa: nenhum fluxo novo começa até resolver ou devolver ao robô.
- A conversa mostra "Automação ativa", "Pausada até…" ou "Em atendimento", com botão para retomar.
- Respostas dadas no próprio aplicativo do Instagram também devem pausar; o evento correspondente no Login Unificado será testado.

### Telas (identidade atual da Malybo)

Regra do quadro de Fluxos: organização como a do ManyChat (bloco "Quando…", cabeçalho colorido por tipo, mensagem visível no bloco, saídas com nome, painel lateral fixo, duplicar e excluir no bloco), com cores, fonte e ícones da Malybo. Nunca mostrar códigos internos, como `msg_2`.

- **Plugins:** Instagram com conectar, conta, permissões, saúde, reconectar e desconectar. Messenger depois.
- **Fluxos:** seletor de canal, gatilho de comentário em 3 passos, novos blocos, prévia de celular, versões.
- **Inbox:** filtro por canal, ícone do canal, prazo da janela, controle da automação e painel do contato.

## 6. Etapas

| Etapa | Entrega | Como validar |
|---|---|---|
| A. Base segura | Correção do conflito robô/atendente, versões, espera, fila, canal nas conversas | Fluxos atuais do WhatsApp continuam iguais |
| B. Instagram: conexão e Inbox | Plugin, webhook, receber e responder DM | Conta da Malybo como testadora |
| C. Construtor | Canal, gatilhos, blocos, condições, prévia | Publicar e executar com teste real |
| D. Comentários | Gatilho, resposta pública, DM, verificação de seguidor | Ver abaixo |
| E. Análise da Meta | Vídeos, textos, conta de teste, envio | Aprovação da Meta |
| F. Messenger | Adaptador, conexão, comentários da Página | Página de teste |
| G. Fechamento | 2 empresas, falhas, carga, exclusão de dados, documentação | Critérios do PRD |

### Automação: o que o ManyChat tem e a ordem para trazer

Levantado em 26/12/2026 percorrendo Minhas automações, Básico, Sequências, Modelos, automação rápida e quadro, com os recursos Pro. Cada item só aparece no CRM quando funciona de verdade.

| Etapa | O que entra |
|---|---|
| 1 (feita, migração 120) | Comentário na publicação, resposta ao story, palavra e primeira mensagem; automação rápida com o celular ao lado; janela Modelos; quadro com "Quando…" e primeiro passo; pedido e conferência de seguidor (Pro no ManyChat); perguntas; entrega de texto e arquivo |
| 2 | Próxima publicação; story específico; pergunta de e-mail salva no contato; botão com link rastreado e lembrete para quem não abriu (os quatro são Pro) |
| 3 | Básico: resposta padrão, perguntas iniciais, menção no story e menu principal. Boas-vindas a novo seguidor só entra se a Meta liberar à conta |
| 4 | Minhas automações: busca, filtros por gatilho e estado, pastas, lixeira, grade, duplicar, execuções e taxa de cliques |
| 5 | Eventos de contato (Pro): novo contato, campo alterado, etiqueta colocada ou tirada, entrada e saída de sequência, data e hora |
| 6 | Sequências; ações; sorteio de caminhos |
| 7 | Link de referência, anúncios, comentários em transmissão ao vivo e publicação compartilhada. Dependem de permissão ou aviso da Meta |

**Como testar comentários antes da aprovação:** consultar pela API oficial os comentários da conta da própria Malybo, em vez de esperar o aviso em tempo real. Preciso confirmar na prática que o acesso padrão basta. Depois da aprovação, a mesma consulta recupera comentários perdidos.

Cada etapa vai em commits próprios. Migração em produção e publicação só com sua autorização.

## 7. Riscos

| Risco | Tratamento |
|---|---|
| Análise da Meta demorar ou recusar | Etapas A a C não dependem dela; clientes só entram após aprovação |
| ManyChat e CRM responderem juntos na mesma conta | Desativar o ManyChat na conta antes de ativar o CRM |
| Outro sistema usa o mesmo app | Não mexer no webhook do WhatsApp nem nas configurações atuais |
| Cliente sem portfólio empresarial | Guia na tela; Login do Instagram como alternativa futura |
| Migração de conversas | Aditiva, com cópia de segurança e volta planejada |
| "Permitir acesso às mensagens" desligado | Teste após conectar, com instrução ao usuário |

## 8. A confirmar durante o desenvolvimento

- Se o toque em botão da DM privada já libera a consulta de seguidor. A documentação cita envio de mensagem, pergunta inicial e menu. Resposta rápida é a alternativa, pois envia uma mensagem.
- Se a consulta de perfil funciona do mesmo modo no Login Unificado. O guia consultado descreve o Login do Instagram.
- Limite de envios por segundo: páginas da Meta divergem (100 e 300). Adotar o menor.
- Texto do Instagram: limite de 1.000 **bytes**; acentos e emojis ocupam mais de um.

## 9. Fontes oficiais

- [Visão geral da plataforma](https://developers.facebook.com/documentation/instagram-platform/overview)
- [Login Unificado](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login)
- [Tokens](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication) e [permissões](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/permissions)
- [Configurar webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup) e [campos](https://developers.facebook.com/documentation/instagram-platform/webhooks/fields)
- [Resposta privada](https://developers.facebook.com/documentation/instagram-platform/private-replies)
- [Perfil do usuário](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/user-profile)
- [Envio de mensagens](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api)
- [Política de mensagens](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy)
