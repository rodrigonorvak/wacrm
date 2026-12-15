import { todayIso } from './money';
import { describeFirstPayment, describeSpecialConditions, moneyText } from './schedule';
import { numberInWords } from './words';
import {
  endDate,
  formatBrl,
  formatDateBr,
  formatDocument,
  type ClientData,
  type ContractTerms,
} from './types';

export const TEMPLATE_VARIABLES: { key: string; label: string }[] = [
  { key: 'contratante_qualificacao', label: 'Parágrafo completo do cliente: nome, documento, endereço e representante' },
  { key: 'contratado_qualificacao', label: 'Parágrafo completo com os seus dados' },
  { key: 'contratante_assinatura', label: 'Linha de assinatura do cliente' },
  { key: 'contratado_assinatura', label: 'Linha da sua assinatura' },
  { key: 'contratante_nome', label: 'Nome completo ou razão social do cliente' },
  { key: 'contratante_documento', label: 'CPF ou CNPJ do cliente (formatado)' },
  { key: 'contratante_tipo_documento', label: '"CPF" ou "CNPJ"' },
  { key: 'contratante_representante', label: 'Responsável legal (só PJ) com CPF' },
  { key: 'contratante_endereco', label: 'Endereço completo do cliente' },
  { key: 'contratante_email', label: 'E-mail do cliente' },
  { key: 'contratante_telefone', label: 'WhatsApp do cliente' },
  { key: 'contratado_nome', label: 'Seu nome (contratado)' },
  { key: 'contratado_documento', label: 'Seu CPF/CNPJ (contratado)' },
  { key: 'primeiro_pagamento', label: 'Frase do primeiro pagamento: já pago, combinado para uma data ou em 2x' },
  { key: 'valor_pago', label: 'Valor do primeiro pagamento (com a explicação, se falta pagar)' },
  { key: 'mensalidade', label: 'Valor da mensalidade' },
  { key: 'mensalidade_extenso', label: 'Mensalidade com o valor por extenso' },
  { key: 'prazo_meses', label: 'Prazo em meses (número)' },
  { key: 'prazo', label: 'Prazo por extenso, ex.: 6 (seis) meses' },
  { key: 'inicio', label: 'Data de início' },
  { key: 'termino', label: 'Data de término (só prazo determinado)' },
  { key: 'dia_vencimento', label: 'Dia do vencimento' },
  { key: 'primeiro_vencimento', label: 'Data do próximo vencimento' },
  { key: 'forma_pagamento', label: 'Forma de pagamento' },
  { key: 'condicoes_especiais', label: 'Texto das condições especiais de início' },
  { key: 'observacoes', label: 'Observações digitadas ao mover para Pago' },
  { key: 'data_hoje', label: 'Data de hoje' },
];

/** Lines between [se x] and [fim] only stay when x happened in the sale. */
export const TEMPLATE_CONDITIONS: { key: string; label: string }[] = [
  { key: 'prazo_determinado', label: 'O contrato tem data para acabar' },
  { key: 'prazo_indeterminado', label: 'O contrato não tem data para acabar' },
  { key: 'valor_especial', label: 'Desconto nos primeiros meses ou até bater a meta' },
  { key: 'primeiro_pagamento', label: 'O primeiro pagamento foi combinado na venda' },
  { key: 'sem_primeiro_pagamento', label: 'Nada foi pago ou combinado na venda' },
  { key: 'observacoes', label: 'Você escreveu observações' },
  { key: 'cliente_empresa', label: 'O cliente é empresa (CNPJ)' },
  { key: 'cliente_pessoa', label: 'O cliente é pessoa física' },
];

export const DEFAULT_CONTRACT_TEMPLATE = `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE MARKETING

CONTRATANTE: {{contratante_nome}}, inscrito(a) no {{contratante_tipo_documento}} sob o nº {{contratante_documento}}, com endereço em {{contratante_endereco}}, e-mail {{contratante_email}}, telefone {{contratante_telefone}}. {{contratante_representante}}

CONTRATADO: {{contratado_nome}}, inscrito sob o nº {{contratado_documento}}.

# 1. OBJETO
O CONTRATADO prestará ao CONTRATANTE serviços de marketing digital, incluindo gestão de anúncios, atendimento e acompanhamento de vendas, conforme combinado entre as partes.

# 2. VALOR E PAGAMENTO
Pela prestação dos serviços, o CONTRATANTE pagará mensalidades de {{mensalidade}}, com vencimento todo dia {{dia_vencimento}}, a partir de {{primeiro_vencimento}}, por {{forma_pagamento}}.
{{primeiro_pagamento}}
{{condicoes_especiais}}

# 3. PRAZO
[se prazo_determinado]
Este contrato vigora por {{prazo}}, de {{inicio}} a {{termino}}.
[fim]
[se prazo_indeterminado]
Este contrato vigora por prazo indeterminado, a partir de {{inicio}}, e pode ser encerrado por qualquer das partes com aviso prévio de 30 (trinta) dias.
[fim]

# 4. CONDIÇÕES ADICIONAIS
{{observacoes}}

# 5. FORO
Fica eleito o foro da comarca do CONTRATADO para dirimir quaisquer dúvidas oriundas deste contrato.

Documento assinado eletronicamente pelas partes em {{data_hoje}}.`;

const BILLING_TEXT: Record<string, string> = {
  UNDEFINED: 'boleto, Pix ou cartão de crédito, à escolha do CONTRATANTE',
  BOLETO: 'boleto bancário',
  PIX: 'Pix',
  CREDIT_CARD: 'cartão de crédito',
};

export function contractVariables(input: {
  client: ClientData;
  terms: ContractTerms;
  paidAmount: number | null;
  contractor: { name: string; document: string; rg?: string; cpf?: string; address?: string };
  today?: Date;
}): Record<string, string> {
  const { client, terms } = input;
  const address = [
    `${client.address}, ${client.address_number}`,
    client.complement,
    client.province,
    `${client.city}/${client.state}`,
    `CEP ${client.postal_code.replace(/(\d{5})(\d{3})/, '$1-$2')}`,
  ]
    .filter(Boolean)
    .join(', ');
  const first = terms.first_payment ?? null;
  const firstText = describeFirstPayment(terms);
  const today = (input.today ?? new Date()).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const start = terms.start_date ?? todayIso(input.today);
  const join = (parts: string[]) => parts.filter(Boolean).join(', ');
  const { contractor } = input;
  const company = client.person_type === 'PJ';
  const contractorDoc = contractor.document.replace(/\D/g, '');
  const contractorCpf = (contractor.cpf ?? '').replace(/\D/g, '');
  const contractorSigns = contractorCpf || contractorDoc;
  const docLabel = (doc: string) => (doc.length === 14 ? 'CNPJ' : 'CPF');
  const signerName = company ? client.legal_rep_name : client.name;
  const signerCpf = formatDocument(company ? client.legal_rep_cpf : client.document);
  const signerDocs = `${client.rg ? `RG n.º ${client.rg} e ` : ''}CPF n.º ${signerCpf}`;
  return {
    contratante_qualificacao: company
      ? `${join([
          `${client.name}, pessoa jurídica de direito privado`,
          `inscrita sob o CNPJ n.º ${formatDocument(client.document)}`,
          `com sede e endereço comercial em ${address}`,
          `neste ato representada por seu representante legal, ${client.legal_rep_name}`,
          signerDocs,
        ])}.`
      : `${join([client.name, signerDocs, `com endereço em ${address}`])}.`,
    contratado_qualificacao: `${join([
      contractor.name,
      contractor.rg ? `RG n.º ${contractor.rg}` : '',
      contractorCpf && contractorCpf !== contractorDoc ? `CPF n.º ${formatDocument(contractorCpf)}` : '',
      contractorDoc ? `inscrito sob o ${docLabel(contractorDoc)} n.º ${formatDocument(contractorDoc)}` : '',
      contractor.address ? `com endereço comercial em ${contractor.address.replace(/\.$/, '')}` : '',
    ])}.`,
    contratante_assinatura: `${signerName} - Contratante, CPF n.º ${signerCpf}`,
    contratado_assinatura: `${contractor.name} - Contratado${
      contractorSigns ? `, ${docLabel(contractorSigns)} n.º ${formatDocument(contractorSigns)}` : ''
    }`,
    contratante_nome: client.name,
    contratante_documento: formatDocument(client.document),
    contratante_tipo_documento: client.person_type === 'PJ' ? 'CNPJ' : 'CPF',
    contratante_representante:
      client.person_type === 'PJ'
        ? `Neste ato representado(a) por ${client.legal_rep_name}, CPF ${formatDocument(client.legal_rep_cpf)}.`
        : '',
    contratante_endereco: address,
    contratante_email: client.email,
    contratante_telefone: client.phone,
    contratado_nome: input.contractor.name,
    contratado_documento: input.contractor.document ? formatDocument(input.contractor.document.replace(/\D/g, '')) : '',
    primeiro_pagamento:
      firstText || (input.paidAmount != null ? `Valor já pago na contratação: ${formatBrl(input.paidAmount)}.` : ''),
    valor_pago:
      first && (first.due_date || first.second)
        ? `${formatBrl(first.amount)} (${firstText.replace(/\.$/, '')})`
        : formatBrl(input.paidAmount ?? 0),
    mensalidade: formatBrl(terms.monthly_value),
    mensalidade_extenso: moneyText(terms.monthly_value),
    prazo_meses: terms.open_ended ? 'indeterminado' : String(terms.months),
    prazo: terms.open_ended
      ? 'prazo indeterminado'
      : `${terms.months} (${numberInWords(terms.months)}) ${terms.months === 1 ? 'mês' : 'meses'}`,
    inicio: formatDateBr(start),
    termino: terms.open_ended ? 'prazo indeterminado' : formatDateBr(endDate(start, terms.months)),
    dia_vencimento: String(Number(terms.first_due_date.slice(8, 10))),
    primeiro_vencimento: formatDateBr(terms.first_due_date),
    forma_pagamento: BILLING_TEXT[terms.billing_type] ?? 'boleto',
    condicoes_especiais: describeSpecialConditions(terms),
    observacoes: terms.notes || 'Nenhuma.',
    data_hoje: today,
  };
}

export function contractFlags(client: Pick<ClientData, 'person_type'>, terms: ContractTerms): Record<string, boolean> {
  return {
    prazo_determinado: !terms.open_ended,
    prazo_indeterminado: !!terms.open_ended,
    valor_especial: !!(terms.intro || terms.goal),
    primeiro_pagamento: !!terms.first_payment,
    sem_primeiro_pagamento: !terms.first_payment,
    observacoes: !!terms.notes,
    cliente_empresa: client.person_type === 'PJ',
    cliente_pessoa: client.person_type === 'PF',
  };
}

const MARK = /^\s*\[\s*(?:se\s+([a-z_]+)|(fim))\s*\]\s*$/i;

/** Problem in the [se …]/[fim] marks or in the variables, or null. */
export function templateProblem(template: string): string | null {
  let open = false;
  for (const line of template.split(/\r?\n/)) {
    const mark = MARK.exec(line);
    if (!mark) continue;
    if (mark[2]) {
      if (!open) return 'há um [fim] sem o [se …] antes.';
      open = false;
      continue;
    }
    if (open) return 'feche com [fim] antes de abrir outro [se …].';
    if (!TEMPLATE_CONDITIONS.some((item) => item.key === mark[1].toLowerCase())) return `a condição [se ${mark[1]}] não existe.`;
    open = true;
  }
  if (open) return 'falta um [fim].';
  for (const match of template.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    if (!TEMPLATE_VARIABLES.some((item) => item.key === match[1])) return `a variável {{${match[1]}}} não existe.`;
  }
  return null;
}

/**
 * 1. Keeps or drops the [se …] blocks. 2. Numbers lines starting with
 * "- " after their heading ("# 7. …" gives 7.1, 7.2). 3. Fills the
 * variables last, so nothing typed by a person is read as markup.
 */
export function renderTemplate(
  template: string,
  vars: Record<string, string>,
  flags: Record<string, boolean> = {},
): string {
  const lines: string[] = [];
  let keep = true;
  let section = '';
  let item = 0;
  for (const line of template.split(/\r?\n/)) {
    const mark = MARK.exec(line);
    if (mark) {
      keep = mark[2] ? true : flags[mark[1].toLowerCase()] !== false;
      continue;
    }
    if (!keep) continue;
    if (line.startsWith('#')) {
      section = /^#\s*(\d+(?:-[A-Z])?)\b/.exec(line)?.[1] ?? '';
      item = 0;
    }
    lines.push(section && line.startsWith('- ') ? `${section}.${++item} ${line.slice(2)}` : line);
  }
  return lines
    .join('\n')
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : match,
    );
}
