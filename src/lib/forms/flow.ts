import type { FormAnswers } from "./answers";
import type { FormField } from "./types";

/**
 * Next screen after `index`, following "se a resposta for X, vá para Y".
 * Thank-you screens end the form: plain navigation skips over them, and
 * only a logic jump (or reaching the end) lands on one.
 */
export function nextFieldIndex(fields: FormField[], index: number, answers: FormAnswers): number {
  const field = fields[index];
  const answer = answers[field.id];
  if (field.logic?.length && answer !== undefined) {
    const picked = Array.isArray(answer) ? answer : [answer];
    const rule = field.logic.find((r) => picked.includes(r.optionId as never));
    if (rule) {
      if (rule.goTo === "end") return firstThankYou(fields);
      const target = fields.findIndex((f) => f.id === rule.goTo);
      if (target >= 0) return target;
    }
  }
  for (let i = index + 1; i < fields.length; i++) {
    if (fields[i].type !== "thankyou") return i;
  }
  return firstThankYou(fields);
}

/** The thank-you screen these answers lead to, replaying the form's logic. */
export function reachedEnding(fields: FormField[], answers: FormAnswers): FormField | null {
  if (fields.length === 0) return null;
  let index = 0;
  for (let steps = 0; steps <= fields.length && index < fields.length; steps++) {
    if (fields[index].type === "thankyou") return fields[index];
    index = nextFieldIndex(fields, index, answers);
  }
  return index < fields.length && fields[index].type === "thankyou" ? fields[index] : null;
}

export function firstThankYou(fields: FormField[]): number {
  const i = fields.findIndex((f) => f.type === "thankyou");
  return i >= 0 ? i : fields.length;
}

/** Replaces "@[fieldId]" mentions with the answers given so far. */
export function pipeMentions(text: string, fields: FormField[], answers: FormAnswers, toText: (f: FormField, a: FormAnswers[string]) => string): string {
  return text.replace(/@\[([a-z0-9]+)\]/g, (_, id: string) => {
    const field = fields.find((f) => f.id === id);
    if (!field) return "";
    const value = answers[id];
    return value === undefined ? "" : toText(field, value);
  });
}
