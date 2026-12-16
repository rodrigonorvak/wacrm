import { describe, expect, it } from 'vitest';
import { CONTRACT_MESSAGES, SENT_TO_SIGN_STEP, contractMessageText, dueSignReminder, reminderStep } from './messages';

const start = new Date('2026-12-16T12:00:00Z').getTime();
const at = (hours: number) => start + hours * 3_600_000;
const sent = { at: new Date(start).toISOString(), step: SENT_TO_SIGN_STEP };

describe('lembretes de assinatura', () => {
  it('avisa com 8h, 12h e 24h, uma vez cada', () => {
    const events = [sent];
    const fired: [number, number][] = [];
    for (let h = 0; h <= 72; h += 1 / 6) {
      const due = dueSignReminder(events, at(h) + 1000);
      if (!due) continue;
      fired.push([due, Math.round(h)]);
      events.push({ at: new Date(at(h)).toISOString(), step: reminderStep(due) });
    }
    expect(fired).toEqual([[8, 8], [12, 12], [24, 24]]);
  });
  it('não avisa contrato antigo nem contrato que não foi enviado', () => {
    expect(dueSignReminder([sent], at(100))).toBeNull();
    expect(dueSignReminder([], at(8))).toBeNull();
  });
  it('recomeça a contagem quando o contrato é enviado de novo', () => {
    const events = [sent, { at: '', step: reminderStep(8) }, { at: new Date(at(30)).toISOString(), step: SENT_TO_SIGN_STEP }];
    expect(dueSignReminder(events, at(31))).toBeNull();
    expect(dueSignReminder(events, at(38))).toBe(8);
  });
});

describe('textos', () => {
  it('troca o nome e põe o link no fim', () => {
    const text = contractMessageText(CONTRACT_MESSAGES.signReminder, 'Maria', 'https://x/contrato/assinar/t');
    expect(text).toContain('Olá, Maria.');
    expect(text).toContain('no link abaixo');
    expect(text.endsWith('/assinar/t')).toBe(true);
    expect(text).not.toContain('{{');
  });
});
