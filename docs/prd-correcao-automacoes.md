# PRD de correção: Automações do CRM Malybo

Versão 1, 26/12/2026. Compara a área Automação do ManyChat (conta @malybo_edu, plano gratuito) com os Fluxos do crm.malybo.com.br.

**Como foi feito:** abri as telas do ManyChat e cliquei nos itens dentro de um rascunho de auditoria. Nada foi publicado nem ativado. O lado do CRM foi conferido no código que está no ar.

**Legenda:** ✅ tem · 🟡 tem em parte · ❌ falta

---

## 1. Resumo

| Área | ManyChat | CRM Malybo hoje | Situação |
|---|---|---|---|
| Gatilhos | 15 (7 do Instagram, 8 de contato) | 3 equivalentes, incompletos, mais "Primeira mensagem" | 🟡 |
| Gatilhos no mesmo fluxo | Quantos quiser | 1 (ou comentário + palavra no Direct) | ❌ |
| Configurar o comentário | 3 etapas com Continuar e barra de progresso | Um formulário único, comprido | ❌ |
| Telefone acompanha a seção | Muda ao tocar no campo | Só muda depois que você altera algo | 🟡 |
| Botão + | 5 grupos, 10 opções, cartões em 2 colunas | Lista simples em menu pequeno | ❌ |
| Conteúdos dentro de uma mensagem | 10 tipos no mesmo bloco | 1 tipo por bloco | ❌ |
| Ações | 18, várias no mesmo bloco | Só etiquetar, uma por bloco | ❌ |
| Prévia da conversa | Telefone clicável, com Reiniciar | Telefone parado, só na configuração do gatilho | 🟡 |
| Lista | Pastas, lixeira, grade, filtros, CTR | Lista por canal, sem esses recursos | 🟡 |
| Básico | 5 automações prontas | Não existe | ❌ |
| Sequências | Existe | Não existe | ❌ |

**Os três erros principais da minha versão:**
1. Pus 4 gatilhos na janela e não avisei ali que faltavam os outros.
2. Transformei as 3 etapas do comentário em um formulário só.
3. O telefone não acompanha a seção que você está configurando.

---

## 2. Janela "Iniciar automação quando…"

### 2.1 Estrutura

| Item | ManyChat | CRM | Corrigir |
|---|---|---|---|
| Título à esquerda, busca à direita | Sim | Sem busca | ❌ |
| Coluna esquerda: Instagram / Eventos de contato | Sim, com a escolhida em cinza | Não tem | ❌ |
| Título e explicação de cada seção | Sim | Não tem | ❌ |
| Cartão: ícone, nome pequeno, frase grande | Sim | Sim | ✅ |
| Escolher um gatilho novo | Soma aos que já existem | Substitui o anterior | ❌ |

As etiquetas PRO não entram: no CRM os recursos não são bloqueados por plano.

### 2.2 Gatilhos do Instagram

| # | Gatilho | O que o ManyChat configura | CRM | Falta |
|---|---|---|---|---|
| 1 | Comentários na publicação ou Reel | 3 etapas (seção 3) | 🟡 | Etapas, "não contém", próxima publicação |
| 2 | Resposta ao story | Todos ou um específico; qualquer resposta ou palavras; atraso; curtir a resposta | 🟡 | Story específico, atraso, curtir |
| 3 | Mensagem no Instagram | Palavras (é, contém, palavra inteira, começa com, não contém) ou intenção por IA | 🟡 | Os modos de comparação, várias condições, intenção por IA |
| 4 | Compartilhar publicação ou Reel no story | Específica, qualquer ou próxima; enviar na hora ou depois | ❌ | Tudo |
| 5 | Anúncios no Instagram | Instruções em 4 passos e atalho para o Gerenciador | ❌ | Tudo |
| 6 | Comentários ao vivo | Palavras-chave | ❌ | Tudo |
| 7 | Link de referência | Link ig.me próprio, Copiar, configurações adicionais | ❌ | Tudo |

O "Primeira mensagem", que só o CRM tem, continua.

### 2.3 Eventos de contato

Todos têm cartão com o evento e "+ Condição" (Filtros gerais e Campos do sistema).

| # | Evento | Configuração própria | CRM |
|---|---|---|---|
| 8 | Novo contato criado | Nenhuma | ❌ |
| 9 | Campo do usuário alterado | Qual campo | ❌ |
| 10 | Campo do sistema alterado | Qual campo | ❌ |
| 11 | Etiqueta atribuída | Qual etiqueta, por condição | ❌ |
| 12 | Etiqueta removida | Qual etiqueta, por condição | ❌ |
| 13 | Inscrito em uma sequência | Qual sequência | ❌ |
| 14 | Saiu de uma sequência | Qual sequência | ❌ |
| 15 | Data e hora | X dias antes ou depois de um campo, horário, repetir todo ano | ❌ |

"Novo contato" e "Etiqueta atribuída" já existem na outra área do CRM (Automações). Falta levá-los para os Fluxos.

---

## 3. Configuração do comentário em etapas

Esta é a parte que você apontou nas imagens.

| Parte | ManyChat | CRM hoje |
|---|---|---|
| Cabeçalho | Voltar, nome do gatilho e lápis para renomear | Voltar e nome fixo |
| Progresso | "Etapa 1 de 3" e barra verde | Não tem |
| Rodapé fixo | Voltar e **Continuar**; na última etapa, **Salvar** | Não tem |
| Continuar | Bloqueado até a etapa estar completa | Não tem |
| Depois de salvar | Resumo numerado 1, 2, 3 com **Editar** | Volta ao mesmo formulário |
| Sair sem salvar | Pergunta se quer continuar editando | Não pergunta |

**Etapa 1, "Qual publicação ou Reel você deseja usar?"**
Cartões: específica (miniaturas e Mostrar todos), todas, próxima. O escolhido ganha contorno e abre.
Telefone: **Publicação**, com a imagem escolhida.

**Etapa 2, "O que acionará a automação?"**
Palavras específicas, com uma caixa "contém" e outra "não contém"; ou qualquer comentário.
Telefone: **Comentários**, mostrando a palavra como se alguém tivesse comentado.

**Etapa 3, "Quer responder também na publicação?"**
Sim, com várias respostas sorteadas, ou Não.
Telefone: **Comentários**, com a resposta do perfil abaixo.

Observação: no editor do ManyChat as etapas ficam ao lado do quadro. O telefone que muda de tela fica na Automação rápida. No CRM as duas coisas ficam juntas, como você pediu.

Os demais gatilhos seguem o mesmo padrão, com o número de etapas que precisarem. "Aceitar erro de digitação", que só o CRM tem, continua na etapa 2.

---

## 4. Quadro

| Item | ManyChat | CRM | Situação |
|---|---|---|---|
| Cartão "Quando…" com gatilhos e "+ Novo gatilho" | Sim | Sim | ✅ |
| Contorno no gatilho que está sendo editado | Sim | Não | ❌ |
| Execuções e CTR em cada gatilho | Sim | Não | ❌ |
| Menu do gatilho | Duplicar, copiar para outra automação, mover, apagar | Só remover | 🟡 |
| Cartão "Então…" com × para desligar | Sim | Abre a etapa, sem × | 🟡 |
| Alça no meio da borda para recolher o painel | Sim, nos dois lados | Não | ❌ |
| Quadro se desloca para o bloco ficar visível | Sim | Não | ❌ |
| Aviso no topo muda conforme o painel | "Toque no passo" / "Editar na barra lateral" | Só o primeiro | 🟡 |
| Botões arrumar, + e − | Direita, 36 px, com nome ao passar o mouse | Tem, 40 px | ✅ |
| Aviso vermelho no campo que falta | Triângulo ao lado do campo | Lista de pendências | 🟡 |
| Nome do bloco editável, com lápis | Sim | Não | ❌ |
| Cabeçalho do painel na cor do bloco | Sim | Só no gatilho | 🟡 |
| Escolher próximo passo dentro do painel | Sim | Só puxando a linha | ❌ |

---

## 5. Botão + e blocos

### 5.1 O botão

Redondo, 60 px, no **alto à direita** do quadro. Abre um painel grande com cartões tracejados em 2 colunas:

| Grupo | Opções |
|---|---|
| Passo inicial | Gatilho |
| Conteúdo | Instagram · + Canal · Iniciar a automação |
| IA | Etapa de IA |
| Lógica | Ações · Condição · Randomizador · Atraso inteligente |
| Extras | Comentar |

No CRM ele já fica no mesmo lugar, com 56 px, mas abre uma lista pequena com blocos técnicos ("Início", "Fim"). Corrigir o painel, os cartões e os grupos.

"+ Canal" abre a janela **Conectar canal** (TikTok, WhatsApp, Facebook, Telegram, SMS, e-mail). No CRM entram só os canais que funcionam: Instagram, WhatsApp e, quando estiver pronto, Messenger.

### 5.2 Bloco de mensagem

É a maior diferença de mecânica. No ManyChat **um bloco** junta vários conteúdos. No CRM cada conteúdo é um bloco.

| Conteúdo | ManyChat | CRM |
|---|---|---|
| Texto, com emoji, campo personalizado e contador de 1000 | Sim | 🟡 bloco separado, sem emoji nem contador |
| Botões no texto | Sim | 🟡 bloco separado |
| Resposta rápida | Sim | ❌ |
| Imagem | Sim | 🟡 bloco separado |
| PDF | Sim | 🟡 bloco separado |
| Atraso entre mensagens | Sim | ❌ (só o bloco Esperar, a partir de 1 minuto) |
| Coleta de dados | Sim | 🟡 bloco separado, só texto |
| Áudio | Sim | ❌ |
| Vídeo | Sim | 🟡 bloco separado |
| Cartão (imagem com botão) | Sim | ❌ |
| Galeria (até 10 cartões) | Sim | ❌ |
| Dinâmico (conteúdo vindo de servidor) | Sim | ❌ |
| Enviar: dentro da janela ou resposta privada ao comentário | Escolha manual | ✅ o CRM decide sozinho |

**Editar botão.** Janela com título (20 caracteres) e "Quando este botão é pressionado": mensagem, etapa de IA, **abrir site**, ações, condição, randomizador, atraso, outra automação ou passo existente. No CRM o botão só liga a outro bloco; falta abrir site, contar o clique e escolher o destino na própria janela.

**Coleta de dados.** Falta quase tudo:
- 11 tipos de resposta: texto, e-mail, celular, múltipla escolha, número, primeiro nome, sobrenome, URL, imagem, data, data e hora.
- Salvar a resposta em um campo do contato.
- Executar ações quando a resposta é válida.
- Prazo (30 minutos no padrão) e saída própria "Se o contato não respondeu".
- Repetir a pergunta até 3 vezes se a resposta for inválida.

### 5.3 Ações

Janela com 4 seções. Um bloco aceita várias ações em sequência.

| Seção | Ações do ManyChat | CRM |
|---|---|---|
| Dados do contato | Adicionar e remover etiqueta | 🟡 uma por bloco |
| | Definir e limpar campo · Excluir contato | ❌ |
| | Consentimento e cancelamento de mensagens | ❌ |
| Automação | Definir campo do robô · Entrar e sair de sequência · Consulta externa · Registrar conversão · Público personalizado · Pausar automações | ❌ |
| Caixa de entrada | Abrir e fechar conversa · Notificar responsáveis | ❌ |
| | Atribuir conversa | 🟡 bloco Encaminhar |
| Anúncios | API de conversões da Meta | ❌ |

O CRM ganha ações que o ManyChat não tem: **criar negócio, mover de etapa no funil e atribuir vendedor**. Parte disso já existe em Automações e será reaproveitada.

"Excluir contato" apaga dados sem volta. Proponho trocar por "Arquivar contato" ou deixar de fora.

### 5.4 Lógica, IA e extras

| Bloco | ManyChat | CRM | Falta |
|---|---|---|---|
| Condição | "Todas" ou "qualquer uma"; várias condições; Recomendados, Filtros gerais, Campos do sistema | 🟡 uma condição | Várias, todas ou qualquer, busca, mais campos |
| Condições do Instagram | Segue a conta, número de seguidores, verificado, última interação, janela aberta, visto por último e outras | 🟡 só "segue o perfil" | As demais que a Meta informar |
| Randomizador | Variações com barra de %, soma 100%, nova variação, sortear a cada vez | ❌ | Tudo |
| Atraso inteligente | Duração (segundos a dias, até 365) ou data; enviar só em certo horário | 🟡 minutos, horas e dias, até 30 | Data, horário permitido, prazo maior |
| Iniciar a automação | Escolhe outra automação | ❌ | Tudo, com proteção contra repetição sem fim |
| Etapa de IA | Objetivo, contexto e botão Gerar | ❌ | Tudo; o CRM já tem IA para usar como base |
| Comentar | Nota no quadro, 3 tamanhos, 2 tamanhos de letra, até 640 caracteres | ❌ | Tudo |

---

## 6. Automação rápida

| Item | ManyChat | CRM |
|---|---|---|
| Seções reveladas aos poucos, com botão **Próximo** | Sim | ❌ tudo aberto |
| Telefone troca ao **tocar** no campo | Sim | 🟡 só ao alterar |
| Contador sempre visível | Sim | 🟡 só perto do limite |
| Boas-vindas com botão | Sim | ✅ |
| Link explicando para que serve a mensagem | Sim | ❌ |
| Pedir para seguir e conferir | Sim | ✅ |
| Pedir e-mail | Sim | ❌ |
| Mensagem com "Adicionar um link" | Sim | 🟡 link só no meio do texto |
| Lembrete para quem não abriu o link | Sim | ❌ |
| Escolher próxima publicação | Sim | ❌ |
| Retomar ou começar de novo | Pergunta ao voltar | ❌ perde o que foi feito |
| Ativar só fica disponível quando completo | Sim | 🟡 sempre disponível, mostra o que falta |
| Perguntas com respostas e envio de arquivo | Não tem ali | ✅ só no CRM, continua |

**Qual tela o telefone mostra**

| Campo tocado | Tela |
|---|---|
| Publicação | Publicação |
| Palavras do comentário e resposta pública | Comentários |
| Boas-vindas, seguir, e-mail, link, lembrete | Direct, rolado até aquela mensagem |
| Story | Story, depois Direct |

---

## 7. Visualização, teste e versões

| Item | ManyChat | CRM |
|---|---|---|
| Visualização no editor | Painel direito com telefone; tocar no botão continua a conversa; Reiniciar | ❌ |
| Teste | Aba ao lado (não carregou no rascunho) | ❌ |
| Histórico de versões | Painel com salvar versão e registro de cada publicação | 🟡 guarda as versões, sem tela |
| Mais ações | Duplicar, converter canal, copiar para outra página, histórico, apagar, voltar ao publicado | 🟡 parte |
| Desfazer, refazer, Salvo, Publicar | Sim | ✅ |

---

## 8. Páginas

### 8.1 Minhas automações

| Item | CRM |
|---|---|
| Busca na lista e filtros por gatilho e por estado | ❌ |
| Pastas e lixeira | ❌ apagar é definitivo |
| Lista ou grade; ordenar por nome e data | ❌ |
| Seleção de várias | ❌ |
| Gatilhos na linha, cada um com liga e desliga | ❌ |
| Execuções | ✅ |
| CTR | ❌ depende de contar cliques |
| Menu: renomear, duplicar, mover, converter canal, apagar | 🟡 parte |

A separação por WhatsApp, Instagram e Messenger com a conversa animada só existe no CRM e fica.

### 8.2 Modelos

A janela segue a mesma organização. O ManyChat tem cerca de 20 modelos; o CRM tem 4 automações rápidas e alguns fluxos. Faltam opções para Lives, anúncios, e-mail, telefone, concurso, cupom, enquete e envio para o WhatsApp.

### 8.3 Básico (não existe no CRM)

| Automação | O que faz |
|---|---|
| Resposta padrão | Responde mensagens que nenhum fluxo reconheceu |
| Novos seguidores | Mensagem 5 minutos depois de seguir |
| Iniciadores de conversa | Até 4 perguntas prontas no Direct, com telefone ao lado |
| Menção no story | Até 6 respostas sorteadas para quem marcou o perfil |
| Menu principal | Opções fixas no Direct |

### 8.4 Sequências (não existe no CRM)

Mensagens em série com intervalo. Vi só a tela inicial. Os itens internos serão definidos antes de começar essa etapa.

---

## 9. Animações

Tempos lidos nas telas. O quadro do ManyChat é desenhado como imagem, então o movimento dele foi só observado.

| Onde | ManyChat | CRM hoje | Meta no CRM |
|---|---|---|---|
| Painel lateral abre e recolhe | Desliza, 0,3 s | Aparece de repente | Deslizar, 0,3 s |
| Alça de recolher | 0,3 s | Não tem | 0,3 s |
| Botão + | 0,15 s | Só a cor | 0,15 s |
| Menu de opções | Aparece em 0,15 s | Padrão do sistema | 0,15 s |
| Cartões ao passar o mouse | Borda e cor, 0,15 s | Borda | 0,15 s |
| Botões | 0,2 s | Parecido | 0,2 s |
| Liga e desliga | 0,3 s | Padrão do sistema | 0,3 s |
| Telefone muda de tela | Troca a tela; Comentários cobre a publicação | Troca seca | Painel de comentários sobe, 0,3 s |
| Mensagens na prévia clicável | Entram com transição | Não tem | Entrar uma por vez, 0,2 s |
| Barra das etapas | Cresce a cada etapa | Não tem | 0,3 s |
| Opção escolhida | Cartão abre | Abre de repente | Abrir suave, 0,2 s |
| Quadro acompanha o bloco | Desliza | Não tem | 0,3 s |

Quem usa o aparelho com movimento reduzido vê as trocas sem animação.

---

## 10. Visual

- **Do ManyChat:** organização, etapas, tamanhos, posições e mecânica.
- **Da Malybo:** rosa no lugar do azul e do verde, fonte, ícones, tema claro e escuro.
- **Não entra:** ícones, ilustrações, textos longos ou código do ManyChat.
- **Contra "cara de IA":** sem emoji decorativo, brilho, degradê, texto explicando o óbvio ou cartão dentro de cartão.

---

## 11. O que depende da Meta

| Recurso | Situação |
|---|---|
| Comentários e Lives | Precisam do acesso avançado, na análise do aplicativo. O aviso de comentários está desligado hoje; o CRM consulta a cada minuto |
| Link de referência e anúncios | O CRM já pede esse aviso ao conectar a conta. Falta ligar no aplicativo da Meta, com seu OK, e usar nos fluxos |
| Menção no story | O CRM já recebe. Falta responder por fluxo |
| Iniciadores e menu principal | A Meta oferece. Iniciadores: limite de 4 e não aparecem no computador |
| **Novos seguidores** | Sem recurso público documentado que eu tenha encontrado. No ManyChat é beta e a Meta escolhe quais contas podem usar. **Pode não ser possível no CRM** |
| **Compartilhar no story** | Não encontrei documentação oficial. Precisa de teste antes de prometer |
| Mensagem depois de 24 horas | A Meta limita. Atrasos longos e sequências precisam avisar isso na tela |
| Curtir a resposta do story | Precisa confirmar na documentação |

Nada será simulado. O que a Meta não permitir não aparece como opção.

---

## 12. Etapas de correção

Cada etapa é testada, mostrada a você e publicada só com seu OK.

| Etapa | Entrega |
|---|---|
| **1. Mecânica que você apontou** | Comentário em 3 etapas com Continuar, resumo e Editar; telefone que troca ao tocar no campo; painel deslizante e alça; botão + novo, com os blocos que já funcionam |
| **2. Gatilhos do Instagram** | Janela com busca e coluna; vários gatilhos por fluxo; mensagem com todos os modos; story específico; Lives, link de referência e anúncios |
| **3. Eventos de contato** | Novo contato, campos, etiquetas e data, com condições |
| **4. Mensagem completa** | Vários conteúdos no mesmo bloco, resposta rápida, áudio, cartão, galeria, botão de site com contagem e coleta de dados completa |
| **5. Ações e lógica** | Várias ações, condições múltiplas, randomizador, atraso completo, iniciar automação, comentário no quadro e etapa de IA |
| **6. Automação rápida e prévia** | Próximo, e-mail, link, lembrete, retomar, telefone clicável e tela de versões |
| **7. Páginas** | Pastas, lixeira, grade, filtros, CTR e Básico |
| **8. Sequências** | Tela própria e os dois eventos de contato ligados a ela |

Compartilhar no story e Novos seguidores entram só se o teste com a Meta der certo.

---

## 13. Quando considerar corrigido

1. Os gatilhos da seção 2 estão na janela e funcionam. Os que a Meta não permitir estão listados com o motivo.
2. Dois gatilhos no mesmo fluxo iniciam a conversa, cada um pela sua regra.
3. Não dá para avançar uma etapa incompleta, e Voltar não perde o que foi preenchido.
4. Tocar em cada campo mostra a tela certa do telefone sem precisar alterar nada.
5. Toda opção do botão + cria um bloco que funciona. Nenhum botão sem função.
6. Tela conferida lado a lado com o ManyChat, no claro, no escuro, no computador e no celular.
7. Fluxos já criados continuam funcionando, inclusive os do WhatsApp.
8. Testado com duas empresas: uma não vê nem aciona nada da outra.
9. Teste real no Instagram, com outro perfil, antes de dizer que está pronto.

---

## 14. O que não consegui verificar

- **Teste**, na prévia: não carregou no rascunho.
- **Sequências** por dentro: abrir exigia criar uma.
- Recursos pagos em funcionamento: vi as telas de configuração, não o resultado.
- Barra que pode aparecer ao passar o mouse sobre um bloco do quadro: não apareceu no teste.

## Fontes da Meta e do ManyChat

- [Avisos do Instagram](https://developers.facebook.com/documentation/instagram-platform/webhooks.md)
- [Permissões de cada aviso](https://developers.facebook.com/documentation/instagram-platform/webhooks/fields)
- [Menção no story](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/story-mention)
- [Iniciadores de conversa](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/ice-breakers)
- [Menu principal](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/messaging-api/persistent-menu)
- [Novos seguidores no ManyChat](https://help.manychat.com/hc/en-us/articles/23096654243740-Follow-to-DM-on-Instagram-Say-Hi-to-New-Followers-BETA)
