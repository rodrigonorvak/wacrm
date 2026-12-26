/** Rules of the steps that decide: condition, randomizer, wait and note. Shared by the editor and the engine. */
import { readAnswer } from "./answers";
import { conditionReady, meetsCondition, type ContactSnapshot } from "./contact-trigger";
import { newId } from "./message";
import type { ConditionNodeConfig, ContactCondition, FlowChannel, WaitNodeConfig } from "./types";
import { waitDurationMs } from "./types";

// ---- Condition ----

export type ConditionSubjectId =
  | ContactCondition["subject"]
  | "var" | "deal_stage" | "last_message" | "window_open"
  | "ig_follows" | "ig_followed" | "ig_verified" | "ig_followers";

export interface StepCondition {
  subject: ConditionSubjectId;
  /** Tag, field, answer or stage. For last_message, the unit of the value. */
  key: string;
  operator: ContactCondition["operator"] | "greater" | "less";
  value?: string;
}

export interface ConditionsConfig {
  match: "all" | "any";
  conditions: StepCondition[];
  true_next: string;
  false_next: string;
}

/** What each one compares: a text, a yes or no, or a number. */
export const SUBJECT_KIND: Record<ConditionSubjectId, "text" | "yes" | "number"> = {
  tag: "yes", custom_field: "text", system_field: "text", var: "text", deal_stage: "yes",
  last_message: "number", window_open: "yes", ig_follows: "yes", ig_followed: "yes", ig_verified: "yes", ig_followers: "number",
};
const NEEDS_KEY = new Set<ConditionSubjectId>(["tag", "custom_field", "system_field", "var", "deal_stage"]);
/** Known only by asking Instagram, at that moment. */
export const asksInstagram = ({ subject }: Pick<StepCondition, "subject">) => subject.startsWith("ig_");

const UNIT_MS: Record<string, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

const numeric = (text: string | undefined | null) => {
  const read = readAnswer("number", text ?? "");
  return read === null ? null : Number(read.replace(",", "."));
};

/** Written before several conditions existed, or the new ones. */
export function stepConditions(raw: Record<string, unknown>): ConditionsConfig {
  const exits = { true_next: String(raw.true_next ?? ""), false_next: String(raw.false_next ?? "") };
  if (Array.isArray(raw.conditions)) {
    return { match: raw.match === "any" ? "any" : "all", conditions: raw.conditions as StepCondition[], ...exits };
  }
  const { subject, subject_key: key = "", operator = "equals", value } = raw as Partial<ConditionNodeConfig>;
  if (subject === "instagram_follows") {
    return { match: "all", conditions: [{ subject: "ig_follows", key: "", operator: "present" }], ...exits };
  }
  if (!subject || !key) return { match: "all", conditions: [], ...exits };
  const to: ConditionSubjectId = subject === "contact_field" ? "system_field" : subject === "tag" ? "tag" : "var";
  return { match: "all", conditions: [{ subject: to, key, operator, ...(value ? { value } : {}) }], ...exits };
}

export function stepConditionReady({ subject, key, operator, value }: StepCondition): boolean {
  const kind = SUBJECT_KIND[subject];
  if (!kind || (NEEDS_KEY.has(subject) && !key)) return false;
  if (kind === "yes") return operator === "present" || operator === "absent";
  if (kind === "number") {
    const wanted = numeric(value);
    return (operator === "greater" || operator === "less") && wanted !== null && wanted >= 0 &&
      (subject !== "last_message" || Boolean(UNIT_MS[key]));
  }
  if (operator === "present" || operator === "absent") return true;
  return operator === "greater" || operator === "less" ? numeric(value) !== null : Boolean(value?.trim());
}

export interface InstagramProfile { follows: boolean; followed: boolean; verified: boolean; followers: number }

export interface ConditionFacts {
  contact: ContactSnapshot;
  vars: Record<string, unknown>;
  /** Stages where the person has an open deal. */
  stages: Set<string>;
  lastMessageAt: number | null;
  windowOpen: boolean;
  now: number;
}

/** Everything but what only Instagram knows. */
export function meetsStepCondition(condition: StepCondition, facts: ConditionFacts, profile?: InstagramProfile): boolean {
  if (!stepConditionReady(condition)) return false;
  const { subject, key, operator, value } = condition;
  const yes = (is: boolean) => is === (operator === "present");
  const compare = (actual: number | null) => {
    const wanted = numeric(value)!;
    return actual !== null && (operator === "greater" ? actual > wanted : actual < wanted);
  };
  switch (subject) {
    case "deal_stage": return yes(facts.stages.has(key));
    case "window_open": return yes(facts.windowOpen);
    // Never wrote: it was not less than that, nor is it known to be more.
    case "last_message": return compare(facts.lastMessageAt === null ? null : (facts.now - facts.lastMessageAt) / UNIT_MS[key]);
    case "ig_follows": return yes(Boolean(profile?.follows));
    case "ig_followed": return yes(Boolean(profile?.followed));
    case "ig_verified": return yes(Boolean(profile?.verified));
    case "ig_followers": return compare(profile?.followers ?? null);
    case "tag": case "custom_field": case "system_field": case "var": {
      const answer = facts.vars[key];
      const text = subject === "var" ? (answer === undefined || answer === null ? "" : String(answer))
        : subject === "custom_field" ? facts.contact.values.get(key) : subject === "system_field" ? facts.contact.fields[key as "name"] : "";
      if (operator === "greater" || operator === "less") return compare(numeric(text));
      if (subject === "var") {
        // Same comparison of the fields: accents and capitals do not count.
        return meetsCondition({ subject: "system_field", key: "name", operator, value }, { fields: { name: text }, tags: new Set(), values: new Map() });
      }
      const wanted = { subject, key, operator, value } as ContactCondition;
      return conditionReady(wanted) && meetsCondition(wanted, facts.contact);
    }
    default: return false;
  }
}

// ---- Randomizer ----

export interface RandomPath { id: string; percent: number; next_node_key: string }
export interface RandomizerConfig {
  paths: RandomPath[];
  /** Off: the same person always goes the same way. */
  every_time: boolean;
}
export const MAX_PATHS = 6;
export const pathName = (index: number) => String.fromCharCode(65 + index);

export function randomizerOf(raw: Record<string, unknown>): RandomizerConfig {
  return { paths: Array.isArray(raw.paths) ? (raw.paths as RandomPath[]) : [], every_time: raw.every_time !== false };
}
export const newRandomizer = (): RandomizerConfig => ({
  paths: [50, 50].map((percent) => ({ id: newId(), percent, next_node_key: "" })), every_time: true,
});

/** Changes one and spreads the difference over the others, so it always adds up to 100. */
export function setPercent(paths: RandomPath[], id: string, wanted: number): RandomPath[] {
  const percent = Math.min(100, Math.max(0, Math.round(wanted) || 0));
  const others = paths.filter((path) => path.id !== id);
  if (others.length === 0) return paths.map((path) => ({ ...path, percent: 100 }));
  const rest = 100 - percent;
  const total = others.reduce((sum, path) => sum + path.percent, 0);
  const shares = others.map((path) => Math.floor(total > 0 ? (path.percent / total) * rest : rest / others.length));
  let left = rest - shares.reduce((sum, share) => sum + share, 0);
  for (let i = 0; left > 0; i = (i + 1) % shares.length, left -= 1) shares[i] += 1;
  const next = new Map(others.map((path, i) => [path.id, shares[i]]));
  return paths.map((path) => ({ ...path, percent: next.get(path.id) ?? percent }));
}
export const evenPaths = (paths: RandomPath[]): RandomPath[] =>
  paths.map((path, i) => ({ ...path, percent: Math.floor(100 / paths.length) + (i < 100 % paths.length ? 1 : 0) }));

/** `roll` goes from 0 to just under 100. */
export function pickPath(paths: RandomPath[], roll: number): RandomPath | null {
  let sum = 0;
  for (const path of paths) {
    sum += path.percent;
    if (roll < sum) return path;
  }
  return null;
}
/** The same number for the same person, spread evenly among people. */
export function steadyRoll(seed: string): number {
  let hash = 0x811c9dc5;
  for (const char of seed) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  return ((hash >>> 0) / 2 ** 32) * 100;
}

// ---- Wait ----

/** Brasília has had no daylight saving since 2019. */
const BRASILIA_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
export const WAIT_STEP_MAX_DAYS = 365;
export const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const minutesOf = (time: string | undefined) => {
  const parts = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time ?? "");
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : null;
};

const at = (year: number, month: number, day: number, minutes: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() + minutes * 60_000 + BRASILIA_MS : null;
};

export function hoursReady(hours: WaitNodeConfig["hours"]): boolean {
  if (!hours) return true;
  const [from, to] = [minutesOf(hours.from), minutesOf(hours.to)];
  return from !== null && to !== null && from !== to && Array.isArray(hours.days) && hours.days.length > 0;
}

/** The first moment from `time` on that is inside the allowed hours. */
export function nextAllowed(time: number, hours: WaitNodeConfig["hours"]): number {
  if (!hours || !hoursReady(hours)) return time;
  const [from, to] = [minutesOf(hours.from)!, minutesOf(hours.to)!];
  const today = Math.floor((time - BRASILIA_MS) / DAY_MS);
  for (let day = today - 1; day <= today + 8; day += 1) {
    if (!hours.days.includes(new Date(day * DAY_MS).getUTCDay())) continue;
    const start = day * DAY_MS + BRASILIA_MS + from * 60_000;
    // "22:00 às 06:00" goes into the next day.
    const end = start + ((to - from + 1440) % 1440) * 60_000;
    if (time < end) return Math.max(time, start);
  }
  return time;
}

/** Null when the step is not filled in. */
export function waitEnd(cfg: Partial<WaitNodeConfig>, now: number, fieldValue?: string): number | null {
  if (!hoursReady(cfg.hours)) return null;
  let end: number | null;
  if (cfg.mode === "date") {
    const { source, day = "", time, field_id } = cfg.date ?? {};
    const minutes = minutesOf(time);
    if (minutes === null) return null;
    if (source === "custom_field") {
      if (!field_id) return null;
      const read = readAnswer("datetime", fieldValue ?? "") ?? readAnswer("date", fieldValue ?? "");
      const parts = /^(\d\d)\/(\d\d)\/(\d{4})(?: (\d\d:\d\d))?$/.exec(read ?? "");
      // The contact has no date to wait for.
      end = parts ? at(Number(parts[3]), Number(parts[2]), Number(parts[1]), minutesOf(parts[4]) ?? minutes) ?? now : now;
    } else {
      const parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
      end = parts ? at(Number(parts[1]), Number(parts[2]), Number(parts[3]), minutes) : null;
    }
    if (end === null) return null;
  } else {
    const ms = waitDurationMs(cfg, WAIT_STEP_MAX_DAYS);
    if (ms === null) return null;
    end = now + ms;
  }
  return nextAllowed(Math.max(end, now), cfg.hours);
}

// ---- Note ----

export const NOTE_MAX = 640;
export interface NoteConfig { text: string; size: "small" | "medium" | "large"; font: "normal" | "large" }
export const NOTE_SIZE: Record<NoteConfig["size"], { label: string; width: number; height: number }> = {
  small: { label: "Pequeno", width: 200, height: 120 },
  medium: { label: "Médio", width: 300, height: 180 },
  large: { label: "Grande", width: 440, height: 260 },
};
export const noteOf = (raw: Record<string, unknown>): NoteConfig => ({
  text: typeof raw.text === "string" ? raw.text : "",
  size: raw.size === "small" || raw.size === "large" ? raw.size : "medium",
  font: raw.font === "large" ? "large" : "normal",
});

// ---- AI step ----

export interface AiCollect {
  id: string;
  /** What to find out, as the author says it. */
  label: string;
  save_to: { type: "system" | "custom"; key: string } | null;
  /** To use it in texts and conditions of the flow. */
  var_key?: string;
}
export const collectKey = ({ id, var_key }: Pick<AiCollect, "id" | "var_key">) => var_key || `ai_${id}`;
export interface AiStepConfig {
  goal: string;
  context: string;
  collect: AiCollect[];
  /** Answers of the AI before giving up. */
  max_replies: number;
  done_next: string;
  /** Empty: the conversation goes to the team. */
  failed_next: string;
}
export const MAX_COLLECT = 8;
export const MAX_AI_REPLIES = 20;
export const AI_GOAL_MAX = 500;
export const AI_CONTEXT_MAX = 4000;
export const aiStepOf = (raw: Record<string, unknown>): AiStepConfig => ({
  goal: typeof raw.goal === "string" ? raw.goal : "",
  context: typeof raw.context === "string" ? raw.context : "",
  collect: Array.isArray(raw.collect) ? (raw.collect as AiCollect[]) : [],
  max_replies: Number.isInteger(raw.max_replies) ? (raw.max_replies as number) : 8,
  done_next: typeof raw.done_next === "string" ? raw.done_next : "",
  failed_next: typeof raw.failed_next === "string" ? raw.failed_next : "",
});

// ---- Problems the editor and the activation show ----

export interface LogicProblem { severity: "error" | "warning"; field?: string; message: string }

export function logicProblems(type: string, raw: Record<string, unknown>, channel: FlowChannel, steps: Set<string>): LogicProblem[] {
  const out: LogicProblem[] = [];
  const error = (field: string, message: string) => out.push({ severity: "error", field, message });
  const target = (field: string, key: string, missing: string) => {
    if (!key) error(field, missing);
    else if (!steps.has(key)) error(field, "O passo escolhido não existe mais.");
  };
  switch (type) {
    case "condition": {
      const { conditions, true_next, false_next } = stepConditions(raw);
      if (conditions.length === 0) error("conditions", "Adicione uma condição.");
      if (!conditions.every(stepConditionReady)) error("conditions", "Complete as condições ou remova a que ficou vazia.");
      if (channel !== "instagram" && conditions.some(asksInstagram)) error("conditions", "Condições do Instagram só valem em fluxos do Instagram.");
      target("true_next", true_next, "Escolha o que acontece quando a condição é verdadeira.");
      target("false_next", false_next, "Escolha o que acontece quando a condição não é verdadeira.");
      break;
    }
    case "randomizer": {
      const { paths } = randomizerOf(raw);
      if (paths.length < 2 || paths.length > MAX_PATHS) error("paths", `O randomizador tem de 2 a ${MAX_PATHS} variações.`);
      if (paths.reduce((sum, { percent }) => sum + percent, 0) !== 100 || paths.some(({ percent }) => !Number.isInteger(percent) || percent < 0)) {
        error("paths", "As porcentagens precisam somar 100%.");
      }
      paths.forEach(({ next_node_key: key }, i) => {
        if (key && !steps.has(key)) error("paths", `O passo da variação ${pathName(i)} não existe mais.`);
        else if (!key) out.push({ severity: "warning", field: "paths", message: `A variação ${pathName(i)} não leva a nenhum passo. Para quem cair nela, a automação termina.` });
      });
      break;
    }
    case "wait": {
      const cfg = raw as Partial<WaitNodeConfig>;
      if (!hoursReady(cfg.hours)) error("hours", "Informe os horários e pelo menos um dia da semana.");
      else if (cfg.mode === "date") {
        const now = Date.now();
        const end = waitEnd(cfg, now);
        if (end === null) error("date", cfg.date?.source === "custom_field" ? "Escolha o campo com a data e o horário." : "Informe a data e o horário.");
        else if (cfg.date?.source !== "custom_field") {
          if (end > now + WAIT_STEP_MAX_DAYS * DAY_MS) error("date", `A data pode ficar até ${WAIT_STEP_MAX_DAYS} dias à frente.`);
          else if (waitEnd({ ...cfg, hours: undefined }, now) === now) out.push({ severity: "warning", field: "date", message: "Essa data já passou. A automação segue sem esperar." });
        }
      } else if (waitDurationMs(cfg, WAIT_STEP_MAX_DAYS) === null) {
        error("amount", `Informe um tempo de espera de até ${WAIT_STEP_MAX_DAYS} dias.`);
      }
      const long = cfg.mode === "date" || Boolean(cfg.hours) || (waitDurationMs(cfg, WAIT_STEP_MAX_DAYS) ?? 0) >= DAY_MS;
      if (long && !out.some(({ severity }) => severity === "error")) {
        out.push({ severity: "warning", field: "amount", message: "O canal só aceita mensagens do fluxo até 24 horas depois da última mensagem da pessoa. Se a espera passar disso, elas só saem se a pessoa escrever de novo." });
      }
      target("next_node_key", String(raw.next_node_key ?? ""), "Escolha o próximo passo depois da espera.");
      break;
    }
    case "start_flow":
      if (!raw.flow_id) error("flow_id", "Escolha a automação que vai começar.");
      break;
    case "ai": {
      const { goal, context, collect, max_replies, done_next, failed_next } = aiStepOf(raw);
      if (!goal.trim()) error("goal", "Descreva o objetivo da IA.");
      if (goal.length > AI_GOAL_MAX) error("goal", `O objetivo passa de ${AI_GOAL_MAX} caracteres.`);
      if (context.length > AI_CONTEXT_MAX) error("context", `O contexto passa de ${AI_CONTEXT_MAX.toLocaleString("pt-BR")} caracteres.`);
      if (collect.length > MAX_COLLECT || collect.some(({ label }) => !label.trim())) error("collect", "Escreva cada informação que a IA vai descobrir ou remova a vazia.");
      if (channel !== "instagram" && collect.some(({ save_to }) => save_to?.type === "system" && save_to.key === "phone")) {
        error("collect", "No WhatsApp, o telefone do contato é o da própria conversa. Salve em um campo do usuário.");
      }
      if (max_replies < 1 || max_replies > MAX_AI_REPLIES) error("max_replies", `A IA pode responder de 1 a ${MAX_AI_REPLIES} vezes.`);
      if (done_next && !steps.has(done_next)) error("done_next", "O passo escolhido não existe mais.");
      if (failed_next && !steps.has(failed_next)) error("failed_next", "O passo escolhido não existe mais.");
      break;
    }
    case "note":
      if (noteOf(raw).text.length > NOTE_MAX) error("text", `O comentário passa de ${NOTE_MAX} caracteres.`);
      break;
  }
  return out;
}

// ---- Exits, with the same ids as the rest of the board ----

/** Steps whose exits are not a single "next_node_key". */
export const hasLogicSlots = (type: string) => ["randomizer", "ai", "start_flow", "note"].includes(type);

export function logicSlots(type: string, raw: Record<string, unknown>): { id: string; label: string; target: string }[] {
  if (type === "randomizer") {
    return randomizerOf(raw).paths.map(({ id, percent, next_node_key }, i) => ({ id: `path:${id}`, label: `${pathName(i)} · ${percent}%`, target: next_node_key }));
  }
  if (type === "ai") {
    const { done_next, failed_next } = aiStepOf(raw);
    return [{ id: "done", label: "Conseguiu", target: done_next }, { id: "failed", label: "Não conseguiu", target: failed_next }];
  }
  return [];
}

export function connectLogicSlot(type: string, raw: Record<string, unknown>, slot: string, target: string): Record<string, unknown> | null {
  if (type === "ai") return slot === "done" ? { done_next: target } : slot === "failed" ? { failed_next: target } : null;
  if (type !== "randomizer") return null;
  const { paths } = randomizerOf(raw);
  return paths.some(({ id }) => slot === `path:${id}`)
    ? { paths: paths.map((path) => (slot === `path:${path.id}` ? { ...path, next_node_key: target } : path)) }
    : null;
}
