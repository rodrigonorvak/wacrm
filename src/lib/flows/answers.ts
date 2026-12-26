/** Reads what the person wrote as the kind of answer the question asked for. */
import type { AnswerKind } from "./message";

const same = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase() || text.trim();

export function matchOption<T extends { id: string; title: string }>(options: T[], answer: { id?: string; text: string }): T | undefined {
  if (answer.id) return options.find(({ id }) => id === answer.id);
  const typed = same(answer.text);
  return typed ? options.find(({ title }) => same(title) === typed) : undefined;
}

function readDate(text: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const br = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?$/.exec(text);
  if (!iso && !br) return null;
  const [day, month] = iso ? [Number(iso[3]), Number(iso[2])] : [Number(br![1]), Number(br![2])];
  const typed = iso ? iso[1] : br![3];
  // A birth year of two digits belongs to the last century when it would be far ahead.
  const year = !typed ? null : typed.length === 4 ? Number(typed) : 2000 + Number(typed) - (Number(typed) > (new Date().getFullYear() % 100) + 10 ? 100 : 0);
  const date = new Date(Date.UTC(year ?? 2000, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || (year !== null && (year < 1900 || year > 2200))) return null;
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(day)}/${two(month)}${year === null ? "" : `/${year}`}`;
}

/** The answer ready to be saved, or null when it is not one. Not for "choice" and "image". */
export function readAnswer(kind: AnswerKind, raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  switch (kind) {
    case "text": return text;
    case "email": return /[^\s@<>,;:()]+@[^\s@<>,;:()]+\.[^\s@<>,;:().]{2,}/.exec(text)?.[0].toLowerCase() ?? null;
    case "phone": {
      if (/\p{L}/u.test(text.replace(/^.*?(?=[+(\d])/, ""))) return null;
      let digits = text.replace(/\D/g, "").replace(/^0+/, "");
      const foreign = /\+/.test(text) || digits.length > 11;
      if (!foreign) {
        if (!/^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(digits)) return null;
        digits = `55${digits}`;
      }
      if (digits.startsWith("55")) return /^55[1-9][1-9](9\d{8}|[2-9]\d{7})$/.test(digits) ? digits : null;
      return digits.length >= 8 && digits.length <= 15 ? digits : null;
    }
    case "number": {
      const value = text.replace(/^r\$\s*/i, "").replace(/\s/g, "");
      if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(value)) return value.replace(/\./g, "");
      return /^-?\d+([.,]\d+)?$/.test(value) ? value.replace(".", ",") : null;
    }
    case "first_name":
    case "last_name": {
      const name = text.replace(/^(o )?(meu (sobre)?nome [eé]|(eu )?me chamo|(eu )?sou [oa]?|[eé])\s+/iu, "").replace(/[.!,]+$/, "").trim();
      return name.length <= 60 && /^\p{L}[\p{L}\p{M}'’ .-]*$/u.test(name) ? name : null;
    }
    case "url": {
      const link = text.split(/\s+/).find((part) => /^(https?:\/\/)?[^\s/@]+\.[a-z]{2,}(?:[:/?#]|$)/i.test(part));
      if (!link) return null;
      try {
        return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).href;
      } catch {
        return null;
      }
    }
    case "date": return readDate(text);
    case "datetime": {
      const parts = /^(\S+?),?\s+(?:[àa]s\s+)?(\d{1,2})(?:[:h](\d{2})?)?\s*(?:min|horas?|hs?)?$/iu.exec(text);
      const date = parts && readDate(parts[1]);
      const [hour, minute] = [Number(parts?.[2]), Number(parts?.[3] ?? 0)];
      return date && hour < 24 && minute < 60 ? `${date} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` : null;
    }
    default: return null;
  }
}

/** What a text of the flow can say about the contact. */
export interface PersonalData {
  name: string;
  email: string;
  phone: string;
  company: string;
  /** Custom fields, by name. */
  fields: Map<string, string>;
}

export const PERSONAL: { token: string; label: string; of: (data: PersonalData) => string }[] = [
  { token: "nome", label: "Nome completo", of: (data) => data.name },
  { token: "primeiro_nome", label: "Primeiro nome", of: (data) => data.name.trim().split(/\s+/)[0] ?? "" },
  { token: "email", label: "E-mail", of: (data) => data.email },
  { token: "telefone", label: "Telefone", of: (data) => data.phone },
  { token: "empresa", label: "Empresa", of: (data) => data.company },
];
const TOKEN = /\{\{\s*(?:vars\.([a-zA-Z0-9_]+)|campo:\s*([^{}]+?)|([a-z_]+))\s*\}\}/g;

/** For the screen: "{{primeiro_nome}}" reads "[Primeiro nome]". */
export const showFields = (text: string) => text.replace(TOKEN, (whole, answer?: string, field?: string, known?: string) => {
  const name = answer ?? field ?? PERSONAL.find(({ token }) => token === known)?.label;
  return name ? `[${name}]` : whole;
});

export const usesPersonalData = (text: string) => [...text.matchAll(TOKEN)].some(([, answer]) => !answer);

/** Unknown names come out empty: the person must never read "{{…}}". */
export function fillText(text: string, answers: Record<string, unknown>, data: PersonalData | null): string {
  return (text ?? "").replace(TOKEN, (_, answer?: string, field?: string, known?: string) => {
    if (answer) return answers[answer] === undefined || answers[answer] === null ? "" : String(answers[answer]);
    if (!data) return "";
    if (field) return data.fields.get(field.trim().toLowerCase()) ?? "";
    return PERSONAL.find(({ token }) => token === known)?.of(data) ?? "";
  });
}
