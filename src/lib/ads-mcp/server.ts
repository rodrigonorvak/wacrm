import {
  agendar,
  cancelarAgendamento,
  executarEscrita,
  explain,
  listarAgendamentos,
  STATUS_AGENDAMENTO,
} from './actions'
import { ESCRITAS, isObject, listar, listarContas, metricas, OBJETIVOS, type Args, type Escrita } from './campaigns'

type Schema = Record<string, unknown>
const str = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra })
const schema = (properties: Schema, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

const conta = str('Id da conta de anúncios, como act_123456.')
const nivel = str('Nível do item.', { enum: ['campanha', 'conjunto', 'anuncio'] })
const id = str('Id do item na Meta, entre aspas.')
const item = schema({ nivel, id }, ['nivel', 'id'])
const lista = schema({ conta, campanha_id: str('Opcional: só desta campanha.') }, ['conta'])
const centavos = {
  type: 'integer',
  minimum: 1,
  description: 'Valor em centavos da moeda da conta. O servidor recusa acima do teto.',
}

const READ = { readOnlyHint: true, openWorldHint: true }
const WRITE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true }

interface Tool {
  description: string
  inputSchema: Schema
  annotations: Schema
  run: (args: Args) => Promise<unknown>
}

const write = (tool: Escrita) => (args: Args) => executarEscrita(tool, args)

const TOOLS: Record<string, Tool> = {
  listar_contas_anuncio: {
    description: 'Contas de anúncios conectadas na Central: id, nome, status e moeda.',
    inputSchema: schema({}),
    annotations: READ,
    run: listarContas,
  },
  listar_campanhas: {
    description: 'Campanhas de uma conta: id, nome, status, objetivo e orçamento.',
    inputSchema: schema({ conta }, ['conta']),
    annotations: READ,
    run: (args) => listar('campanha', args),
  },
  listar_conjuntos: {
    description: 'Conjuntos de anúncios de uma conta: id, nome, status e orçamento, quando fica no conjunto.',
    inputSchema: lista,
    annotations: READ,
    run: (args) => listar('conjunto', args),
  },
  listar_anuncios: {
    description: 'Anúncios de uma conta: id, nome e status.',
    inputSchema: lista,
    annotations: READ,
    run: (args) => listar('anuncio', args),
  },
  metricas: {
    description:
      'Gasto, impressões, cliques, CTR, CPC e conversões no período. Informe id para um item, ou conta para todos do nível que veicularam. A Meta repete o mesmo resultado em vários tipos de conversão: não some os tipos.',
    inputSchema: schema({ nivel, id, conta, desde: str('AAAA-MM-DD'), ate: str('AAAA-MM-DD') }, [
      'nivel',
      'desde',
      'ate',
    ]),
    annotations: READ,
    run: metricas,
  },
  pausar: {
    description: 'Pausa uma campanha, um conjunto ou um anúncio. Se já estiver pausado, só devolve o estado.',
    inputSchema: item,
    annotations: WRITE,
    run: write('pausar'),
  },
  retomar: {
    description: 'Ativa uma campanha, um conjunto ou um anúncio, que volta a gastar.',
    inputSchema: item,
    annotations: WRITE,
    run: write('retomar'),
  },
  alterar_orcamento: {
    description: 'Troca o valor do orçamento que o item já usa, diário ou vitalício.',
    inputSchema: schema(
      { nivel: str('Nível do item.', { enum: ['campanha', 'conjunto'] }), id, valor_centavos: centavos },
      ['nivel', 'id', 'valor_centavos'],
    ),
    annotations: WRITE,
    run: write('alterar_orcamento'),
  },
  publicar_campanha: {
    description:
      'Cria uma campanha sempre pausada, com o orçamento na campanha. Pode criar junto um conjunto e os anúncios dele, também pausados. Cada chamada cria uma campanha nova.',
    inputSchema: schema(
      {
        conta,
        nome: str('Nome da campanha.'),
        objetivo: str('Objetivo da Meta.', { enum: OBJETIVOS }),
        orcamento_centavos: centavos,
        tipo_orcamento: str('Padrão: diario.', { enum: ['diario', 'vitalicio'] }),
        categorias_especiais: {
          type: 'array',
          items: { type: 'string' },
          description: 'Categorias especiais da Meta, como HOUSING ou EMPLOYMENT. Padrão: nenhuma.',
        },
        conjunto: schema(
          {
            nome: str('Nome do conjunto.'),
            otimizacao: str('optimization_goal da Meta, como OFFSITE_CONVERSIONS ou CONVERSATIONS.'),
            publico: { type: 'object', description: 'targeting no formato da Meta.' },
            objeto_promovido: { type: 'object', description: 'promoted_object da Meta: pixel, página etc.' },
            destino: str('destination_type da Meta, como WHATSAPP ou WEBSITE.'),
            cobranca: str('billing_event da Meta. Padrão: IMPRESSIONS.'),
            inicio: str('Data e hora ISO com fuso.'),
            fim: str('Data e hora ISO com fuso. Obrigatório no orçamento vitalício.'),
          },
          ['nome', 'otimizacao', 'publico'],
        ),
        anuncios: {
          type: 'array',
          maxItems: 10,
          items: schema(
            { nome: str('Nome do anúncio.'), criativo_id: str('Id de um criativo que já existe na conta.') },
            ['nome', 'criativo_id'],
          ),
        },
      },
      ['conta', 'nome', 'objetivo', 'orcamento_centavos'],
    ),
    annotations: { ...WRITE, destructiveHint: false, idempotentHint: false },
    run: write('publicar_campanha'),
  },
  agendar_acao: {
    description: 
      'Pede uma ação com hora marcada. Nasce aguardando_aprovacao e só roda se o administrador aprovar na Central antes do horário. Depois disso, o servidor executa sozinho, mesmo com o agente desligado.',
    inputSchema: schema(
      {
        ferramenta: str('Ação a executar.', { enum: ESCRITAS }),
        parametros: { type: 'object', description: 'Os mesmos parâmetros da ferramenta.' },
        executar_em: str('Data e hora ISO com fuso, como 2026-12-20T08:00:00-03:00.'),
        motivo: str('Por que fazer e o efeito esperado, com os números usados. O administrador lê antes de decidir.'),
      },
      ['ferramenta', 'parametros', 'executar_em'],
    ),
    annotations: { ...WRITE, idempotentHint: false },
    run: agendar,
  },
  listar_agendamentos: {
    description: 'Até 100 agendamentos, do horário mais distante para o mais antigo, com status e resultado.',
    inputSchema: schema({
      status: str('Opcional.', { enum: STATUS_AGENDAMENTO }),
    }),
    annotations: READ,
    run: listarAgendamentos,
  },
  cancelar_agendamento: {
    description: 'Cancela um agendamento que ainda não começou.',
    inputSchema: schema({ id: str('Id do agendamento.') }, ['id']),
    annotations: WRITE,
    run: cancelarAgendamento,
  },
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']

/** Answers one JSON-RPC message, or null when there is nothing to answer. */
export async function handleMcp(message: unknown): Promise<object | null> {
  const fail = (code: number, text: string, rpcId: string | number | null = null) => ({
    jsonrpc: '2.0',
    id: rpcId,
    error: { code, message: text },
  })
  if (!isObject(message) || message.jsonrpc !== '2.0') {
    return fail(-32600, 'Envie uma mensagem JSON-RPC 2.0 por vez.')
  }
  if (typeof message.method !== 'string') return fail(-32600, 'Falta method.')
  if (message.id === undefined) return null
  const rpcId = message.id
  if (typeof rpcId !== 'string' && typeof rpcId !== 'number') return fail(-32600, 'id inválido.')

  const ok = (result: object) => ({ jsonrpc: '2.0', id: rpcId, result })
  const params = isObject(message.params) ? message.params : {}
  switch (message.method) {
    case 'initialize':
      return ok({
        protocolVersion: VERSIONS.find((version) => version === params.protocolVersion) ?? VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'malybo-campanhas', version: '1.0.0' },
        instructions:
          'Campanhas do Meta Ads das contas conectadas na Central do CRM Malybo. Orçamentos em centavos. Depois de um erro de tempo, consulte o estado antes de repetir uma escrita.',
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({
        tools: Object.entries(TOOLS).map(([name, { description, inputSchema, annotations }]) => ({
          name,
          description,
          inputSchema,
          annotations,
        })),
      })
    case 'tools/call': {
      const name = String(params.name)
      if (!Object.hasOwn(TOOLS, name)) return fail(-32602, 'Ferramenta desconhecida.', rpcId)
      try {
        const result = await TOOLS[name].run(isObject(params.arguments) ? params.arguments : {})
        return ok({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result })
      } catch (error) {
        return ok({ content: [{ type: 'text', text: explain(error) }], isError: true })
      }
    }
    default:
      return fail(-32601, 'Método desconhecido.', rpcId)
  }
}
