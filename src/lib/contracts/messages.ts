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
/** WhatsApp sends that are tried again when they fail. */
export const WHATSAPP_STEPS = {
  form: 'Link do formulário por WhatsApp',
  sign: 'Link de assinatura do cliente por WhatsApp',
  contractorSign: 'Seu link de assinatura por WhatsApp',
  welcome: 'Boas-vindas por WhatsApp',
} as const;
export type WhatsAppStep = keyof typeof WHATSAPP_STEPS;
/** After this long without success the message is old news. */
const RETRY_DAYS = 7;

/** Sends whose last attempt failed. */
export function failedWhatsAppSteps(events: { at: string; step: string; ok: boolean; detail?: string }[], now: number): WhatsAppStep[] {
  return (Object.keys(WHATSAPP_STEPS) as WhatsAppStep[]).filter((key) => {
    const last = events.filter((item) => item.step === WHATSAPP_STEPS[key]).at(-1);
    return (
      !!last &&
      !last.ok &&
      !!last.detail?.startsWith('WhatsApp não enviado') &&
      now - new Date(last.at).getTime() < RETRY_DAYS * 86_400_000
    );
  });
}

export const reminderStep = (hours: number) => `Lembrete de assinatura (${hours}h)`;

/** Which reminder is due now, counting from the last time the client really got the contract. */
export function dueSignReminder(events: { at: string; step: string; ok?: boolean }[], now: number): number | null {
  const start = events.findLastIndex(
    (item) => item.step === SENT_TO_SIGN_STEP || (item.step === WHATSAPP_STEPS.sign && !!item.ok),
  );
  if (start < 0) return null;
  const elapsed = (now - new Date(events[start].at).getTime()) / 3_600_000;
  const hours = SIGN_REMINDER_HOURS.find((h) => elapsed >= h && elapsed < h + REMINDER_GRACE_HOURS);
  if (!hours) return null;
  return events.slice(start).some((item) => item.step === reminderStep(hours)) ? null : hours;
}
