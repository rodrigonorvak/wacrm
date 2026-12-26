/** The actions step: several things done in order, without talking to the person. */
import { isPaidStageName } from "@/lib/pipelines/paid-stage";
import { SYSTEM_FIELDS } from "./contact-trigger";
import { newId } from "./message";
import type { FlowChannel, SystemField } from "./types";

export interface FieldRef { type: "system" | "custom"; key: string }
export type MetaActionEvent = "Lead" | "Schedule" | "LeadDisqualified";

export type FlowAction = { id: string } & (
  | { kind: "add_tag" | "remove_tag"; tag_id: string }
  | { kind: "set_field"; field: FieldRef | null; value: string }
  | { kind: "clear_field"; field: FieldRef | null }
  | { kind: "webhook"; url: string; save: { path: string; var_key: string }[] }
  | { kind: "pause_bot"; minutes: number }
  | { kind: "open_conversation" | "close_conversation" }
  | { kind: "assign_conversation"; user_id: string }
  | { kind: "notify"; user_ids: string[]; text: string }
  | { kind: "create_deal" | "move_deal"; pipeline_id: string; stage_id: string }
  | { kind: "assign_seller"; profile_id: string }
  | { kind: "meta_event"; event: MetaActionEvent; pipeline_id: string }
);
export type ActionKind = FlowAction["kind"];

export interface ActionsNodeConfig { actions: FlowAction[]; next_node_key: string }

export const MAX_ACTIONS = 15;
export const MAX_WEBHOOK_SAVES = 5;
export const NOTICE_MAX = 300;
/** 0 = until someone gives the conversation back to the robots. */
export const PAUSES: [number, string][] = [
  [30, "30 minutos"], [60, "1 hora"], [240, "4 horas"], [1440, "1 dia"], [4320, "3 dias"], [10080, "7 dias"], [0, "Até alguém liberar"],
];
export const META_EVENTS: Record<MetaActionEvent, string> = {
  Lead: "Lead", Schedule: "Agendamento", LeadDisqualified: "Lead desqualificado",
};

export const ACTIONS: Record<ActionKind, { label: string; about: string }> = {
  add_tag: { label: "Pôr etiqueta", about: "Marca o contato com uma etiqueta" },
  remove_tag: { label: "Tirar etiqueta", about: "Remove uma etiqueta do contato" },
  set_field: { label: "Preencher campo", about: "Grava um valor no cadastro do contato" },
  clear_field: { label: "Limpar campo", about: "Apaga o valor de um campo do contato" },
  webhook: { label: "Consulta externa", about: "Envia os dados para outro sistema e guarda o que ele responder" },
  pause_bot: { label: "Pausar automações", about: "Os robôs param de responder nesta conversa" },
  open_conversation: { label: "Abrir conversa", about: "A conversa volta para a lista de abertas" },
  close_conversation: { label: "Fechar conversa", about: "Marca a conversa como resolvida" },
  assign_conversation: { label: "Atribuir conversa", about: "Passa a conversa para alguém da equipe" },
  notify: { label: "Avisar a equipe", about: "Envia um aviso no CRM para quem você escolher" },
  create_deal: { label: "Criar negócio", about: "Coloca o contato em uma etapa do funil" },
  move_deal: { label: "Mover de etapa", about: "Leva o negócio aberto para outra etapa" },
  assign_seller: { label: "Atribuir vendedor", about: "Define quem cuida do negócio aberto" },
  meta_event: { label: "Conversão da Meta", about: "Avisa a Meta para melhorar os anúncios" },
};

export const ACTION_GROUPS: { id: string; name: string; about: string; kinds: ActionKind[] }[] = [
  { id: "contact", name: "Dados do contato", about: "O que muda no cadastro da pessoa.", kinds: ["add_tag", "remove_tag", "set_field", "clear_field"] },
  { id: "deal", name: "Funil de vendas", about: "O que muda no negócio da pessoa.", kinds: ["create_deal", "move_deal", "assign_seller"] },
  { id: "inbox", name: "Caixa de entrada", about: "O que muda na conversa e quem fica sabendo.", kinds: ["assign_conversation", "notify", "open_conversation", "close_conversation"] },
  { id: "automation", name: "Automação", about: "Pausar o robô e falar com outros sistemas.", kinds: ["pause_bot", "webhook"] },
  { id: "ads", name: "Anúncios", about: "O que o CRM conta para a Meta.", kinds: ["meta_event"] },
];

export const actionsOf = (raw: Record<string, unknown>): ActionsNodeConfig => ({
  actions: Array.isArray(raw.actions) ? (raw.actions as FlowAction[]) : [],
  next_node_key: typeof raw.next_node_key === "string" ? raw.next_node_key : "",
});

export function newAction(kind: ActionKind): FlowAction {
  const id = newId();
  switch (kind) {
    case "add_tag": case "remove_tag": return { id, kind, tag_id: "" };
    case "set_field": return { id, kind, field: null, value: "" };
    case "clear_field": return { id, kind, field: null };
    case "webhook": return { id, kind, url: "", save: [] };
    case "pause_bot": return { id, kind, minutes: 60 };
    case "open_conversation": case "close_conversation": return { id, kind };
    case "assign_conversation": return { id, kind, user_id: "" };
    case "notify": return { id, kind, user_ids: [], text: "" };
    case "create_deal": case "move_deal": return { id, kind, pipeline_id: "", stage_id: "" };
    case "assign_seller": return { id, kind, profile_id: "" };
    case "meta_event": return { id, kind, event: "Lead", pipeline_id: "" };
  }
}

/** Stages of sale and of appointment ask for a value or a date that only a person knows. */
export const needsPerson = ({ name, stage_type }: { name: string; stage_type?: string | null }) =>
  stage_type === "purchase" || stage_type === "schedule" || isPaidStageName(name);

/** The older step had a single tag. */
export const upgradeTagStep = (cfg: Record<string, unknown>): ActionsNodeConfig => ({
  actions: [{ id: newId(), kind: cfg.mode === "remove" ? "remove_tag" : "add_tag", tag_id: typeof cfg.tag_id === "string" ? cfg.tag_id : "" }],
  next_node_key: typeof cfg.next_node_key === "string" ? cfg.next_node_key : "",
});

/** The robots stop here, so nothing can come after it. */
export const stopsFlow = (config: ActionsNodeConfig) => config.actions.some(({ kind }) => kind === "pause_bot");

const webAddress = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url.trim());
    return (protocol === "https:" || protocol === "http:") && hostname.includes(".");
  } catch {
    return false;
  }
};

/** What is missing in one action, or null. */
export function actionProblem(action: FlowAction, channel: FlowChannel): string | null {
  switch (action.kind) {
    case "add_tag": case "remove_tag": return action.tag_id ? null : "Escolha a etiqueta.";
    case "set_field": case "clear_field": {
      const { field } = action;
      if (!field?.key) return "Escolha o campo.";
      if (field.type === "system" && !(field.key in SYSTEM_FIELDS)) return "Escolha o campo.";
      if (field.type === "system" && field.key === "phone" && channel !== "instagram") return "No WhatsApp, o telefone do contato é o da própria conversa e não pode mudar.";
      if (action.kind === "clear_field" && field.type === "system" && (field.key as SystemField) === "name") return "O nome do contato não pode ficar vazio.";
      return action.kind === "set_field" && !action.value.trim() ? "Escreva o valor." : null;
    }
    case "webhook":
      if (!webAddress(action.url)) return "Informe o endereço completo, começando com https://.";
      if (action.save.some(({ path, var_key }) => !path.trim() || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(var_key))) return "Complete o que guardar da resposta. O nome só aceita letras sem acento, números e _.";
      return action.save.length > MAX_WEBHOOK_SAVES ? `Dá para guardar até ${MAX_WEBHOOK_SAVES} informações da resposta.` : null;
    case "pause_bot": return PAUSES.some(([minutes]) => minutes === action.minutes) ? null : "Escolha por quanto tempo.";
    case "assign_conversation": return action.user_id ? null : "Escolha a pessoa da equipe.";
    case "notify":
      if (!action.user_ids.length) return "Escolha quem recebe o aviso.";
      if (!action.text.trim()) return "Escreva o aviso.";
      return action.text.length > NOTICE_MAX ? `O aviso passa de ${NOTICE_MAX} caracteres.` : null;
    case "create_deal": case "move_deal": return action.pipeline_id && action.stage_id ? null : "Escolha o funil e a etapa.";
    case "assign_seller": return action.profile_id ? null : "Escolha o vendedor.";
    case "meta_event": return action.pipeline_id && action.event in META_EVENTS ? null : "Escolha o evento e o funil.";
    case "open_conversation": case "close_conversation": return null;
    default: return "Esta ação não existe.";
  }
}

export function actionProblems(raw: Record<string, unknown>, channel: FlowChannel, steps: Set<string>) {
  const out: { severity: "error"; field: string; message: string }[] = [];
  const error = (field: string, message: string) => out.push({ severity: "error", field, message });
  const config = actionsOf(raw);
  const { actions, next_node_key: next } = config;
  if (actions.length === 0) error("actions", "Adicione uma ação.");
  if (actions.length > MAX_ACTIONS) error("actions", `Um bloco aceita até ${MAX_ACTIONS} ações. Continue em outro bloco.`);
  actions.forEach((action, i) => {
    const problem = actionProblem(action, channel);
    if (problem) error(`actions.${i}`, problem);
    if (action.kind === "pause_bot" && i < actions.length - 1) error(`actions.${i}`, "Pausar automações encerra este fluxo. Deixe por último.");
  });
  if (stopsFlow(config) && next) error("next_node_key", "Pausar automações encerra este fluxo. Tire o próximo passo.");
  else if (next && !steps.has(next)) error("next_node_key", "O próximo passo não existe mais.");
  return out;
}
