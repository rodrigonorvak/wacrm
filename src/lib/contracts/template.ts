import { describeFirstPayment } from './schedule';
import {
  describeSpecialConditions,
  formatBrl,
  formatDateBr,
  formatDocument,
  type ClientData,
  type ContractTerms,
} from './types';

export const TEMPLATE_VARIABLES: { key: string; label: string }[] = [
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
  { key: 'prazo_meses', label: 'Prazo em meses' },
  { key: 'dia_vencimento', label: 'Dia do vencimento' },
  { key: 'primeiro_vencimento', label: 'Data do próximo vencimento' },
  { key: 'forma_pagamento', label: 'Forma de pagamento' },
  { key: 'condicoes_especiais', label: 'Texto das condições especiais de início' },
  { key: 'observacoes', label: 'Observações digitadas ao mover para Pago' },
  { key: 'data_hoje', label: 'Data de hoje' },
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
Este contrato vigora por {{prazo_meses}} meses a partir da data de assinatura.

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
  contractor: { name: string; document: string };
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
  return {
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
    prazo_meses: String(terms.months),
    dia_vencimento: String(Number(terms.first_due_date.slice(8, 10))),
    primeiro_vencimento: formatDateBr(terms.first_due_date),
    forma_pagamento: BILLING_TEXT[terms.billing_type] ?? 'boleto',
    condicoes_especiais: describeSpecialConditions(terms),
    observacoes: terms.notes || 'Nenhuma.',
    data_hoje: today,
  };
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : match,
  );
}
