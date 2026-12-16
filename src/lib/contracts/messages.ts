/**
 * WhatsApp texts of the contract flow. Each one mirrors a template approved by
 * Meta: the template is what is sent; while it is not approved the same words go
 * as a message with a button, which only arrives inside the 24h window.
 */
export interface ContractMessage {
  template: string;
  /** Same body as the template, with {{1}} as the person's name. */
  body: string;
  /** Button that opens the link (20 characters at most). */
  button: string;
}

export const CONTRACT_MESSAGES = {
  form: {
    template: 'malybo_formulario_v2',
    body: 'Olá, {{1}}. Agradecemos a confiança na Malybo. Para confeccionarmos seu contrato, solicitamos o preenchimento dos seus dados no formulário abaixo.',
    button: 'Preencher formulário',
  },
  sign: {
    template: 'malybo_contrato_v2',
    body: 'Olá, {{1}}. Seu contrato com a Malybo foi confeccionado e está disponível para leitura e assinatura no botão abaixo. Em caso de dúvida, responda a esta mensagem.',
    button: 'Ler e assinar',
  },
  signReminder: {
    template: 'malybo_contrato_lembrete_v2',
    body: 'Olá, {{1}}. Seu contrato com a Malybo aguarda assinatura. O documento está disponível no botão abaixo.',
    button: 'Ler e assinar',
  },
  contractorSign: {
    template: 'malybo_contrato_contratado_v2',
    body: 'O contrato de {{1}} foi gerado e aguarda a assinatura da Malybo. Acesse o documento no botão abaixo.',
    button: 'Ler e assinar',
  },
  welcome: {
    template: 'malybo_boas_vindas_v2',
    body: 'Olá, {{1}}. Seu contrato foi assinado e seu acesso ao sistema da Malybo está liberado. Crie sua senha no botão abaixo.',
    button: 'Criar senha',
  },
} satisfies Record<string, ContractMessage>;

/** Plain text version: there is no button, so the link goes at the end. */
export function contractMessageText(message: ContractMessage, name: string, link: string): string {
  return `${message.body.replace('{{1}}', () => name).replace('no botão abaixo', 'no link abaixo')}\n\n${link}`;
}

/** Hours after the contract is sent when an unsigned client is reminded. */
export const SIGN_REMINDER_HOURS = [8, 12, 24] as const;
/** A reminder later than this is dropped instead of arriving out of time. */
const REMINDER_GRACE_HOURS = 4;

export const SENT_TO_SIGN_STEP = 'Contrato enviado para assinatura';
export const reminderStep = (hours: number) => `Lembrete de assinatura (${hours}h)`;

/** Which reminder is due now, counting from the last time the contract was sent. */
export function dueSignReminder(events: { at: string; step: string }[], now: number): number | null {
  const start = events.map((item) => item.step).lastIndexOf(SENT_TO_SIGN_STEP);
  if (start < 0) return null;
  const elapsed = (now - new Date(events[start].at).getTime()) / 3_600_000;
  const hours = SIGN_REMINDER_HOURS.find((h) => elapsed >= h && elapsed < h + REMINDER_GRACE_HOURS);
  if (!hours) return null;
  return events.slice(start).some((item) => item.step === reminderStep(hours)) ? null : hours;
}
