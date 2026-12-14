import type { FormField } from "./types";

/** Answer values: text for most fields, string[] for multi-choice, object for address. */
export type AddressAnswer = {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
};
export type FormAnswer = string | string[] | AddressAnswer | boolean;
export type FormAnswers = Record<string, FormAnswer>;

export const onlyDigits = (value: string) => value.replace(/\D/g, "");

export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i);
    const digit = ((sum * 10) % 11) % 10;
    if (digit !== Number(cpf[size])) return false;
  }
  return true;
}

export function isValidCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  const calc = (size: number) => {
    const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export function formatPhoneBr(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function formatCpf(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function formatCnpj(value: string): string {
  const d = onlyDigits(value).slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export function formatMoney(value: string): string {
  const d = onlyDigits(value).slice(0, 13);
  if (!d) return "";
  const cents = Number(d) / 100;
  return cents.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatCep(value: string): string {
  const d = onlyDigits(value).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function isEmpty(answer: FormAnswer | undefined): boolean {
  if (answer === undefined || answer === null) return true;
  if (typeof answer === "boolean") return !answer;
  if (typeof answer === "string") return answer.trim() === "";
  if (Array.isArray(answer)) return answer.length === 0;
  return !answer.cep && !answer.street;
}

/** Returns an error message, or null when the answer is fine. */
export function validateAnswer(field: FormField, answer: FormAnswer | undefined): string | null {
  if (isEmpty(answer)) {
    if (field.type === "terms" && field.required !== false) return "Para continuar, aceite os termos.";
    return field.required ? "Esta pergunta é obrigatória." : null;
  }
  const text = typeof answer === "string" ? answer.trim() : "";
  switch (field.type) {
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? null : "Digite um e-mail válido.";
    case "phone": {
      const digits = onlyDigits(text);
      return digits.length >= 10 && digits.length <= 13 ? null : "Digite um telefone com DDD.";
    }
    case "url":
      return /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(text) ? null : "Digite um link válido.";
    case "cpf":
      return isValidCpf(text) ? null : "CPF inválido.";
    case "cnpj":
      return isValidCnpj(text) ? null : "CNPJ inválido.";
    case "number":
      return /^-?\d+([.,]\d+)?$/.test(text) ? null : "Digite apenas números.";
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? null : "Escolha uma data.";
    case "address": {
      const a = answer as AddressAnswer;
      if (field.required && (!a.street || !a.city)) return "Preencha o endereço.";
      return null;
    }
    default:
      break;
  }
  if (field.maxLength && text.length > field.maxLength) return `Use no máximo ${field.maxLength} caracteres.`;
  return null;
}

/** Plain-text version of an answer for the CRM and the responses table. */
export function answerToText(field: FormField, answer: FormAnswer | undefined): string {
  if (answer === undefined || answer === null) return "";
  if (typeof answer === "boolean") return answer ? "Aceito" : "";
  if (Array.isArray(answer)) {
    return answer
      .map((value) => field.options?.find((o) => o.id === value)?.label ?? value)
      .join(", ");
  }
  if (typeof answer === "object") {
    const a = answer;
    return [
      [a.street, a.number].filter(Boolean).join(", "),
      a.complement,
      a.district,
      [a.city, a.state].filter(Boolean).join(" - "),
      a.cep,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (field.type === "choice" || field.type === "dropdown") {
    return field.options?.find((o) => o.id === answer)?.label ?? answer;
  }
  return answer;
}
