/**
 * The message step: several contents in one block, sent in order.
 *
 * It waits for the person at a question, and at the end when there is a button
 * that leads to a step. A button that opens a site gives no notice back, so
 * nothing waits for it.
 */
import {
  fileExtension, INSTAGRAM_FILES, INSTAGRAM_MAX_OPTIONS, INSTAGRAM_TEXT_BYTES, textBytes,
} from "@/lib/instagram/constants";
import { waitDurationMs, type FlowChannel, type SetTagNodeConfig, type SystemField, type WaitUnit } from "./types";

export type AnswerKind =
  | "text" | "email" | "phone" | "choice" | "number" | "first_name" | "last_name" | "url" | "image" | "date" | "datetime";

export interface MessageButton {
  id: string;
  title: string;
  action: "step" | "url";
  next_node_key: string;
  url?: string;
}
/** Under the last text, gone once the person answers. Instagram only. */
export type QuickReply = Pick<MessageButton, "id" | "title" | "next_node_key">;

export interface TextBlock { id: string; kind: "text"; text: string; buttons: MessageButton[] }
export type FileKind = "image" | "video" | "audio" | "document";
export interface FileBlock { id: string; kind: FileKind; url: string; filename: string; caption?: string }
export interface DelayBlock { id: string; kind: "delay"; seconds: number }
export interface MessageCard { id: string; title: string; subtitle: string; image: string; buttons: MessageButton[] }
export interface CardsBlock {
  id: string;
  kind: "card" | "gallery";
  /** WhatsApp asks for a text above a gallery. */
  text?: string;
  cards: MessageCard[];
}
export interface QuestionBlock {
  id: string;
  kind: "question";
  text: string;
  answer: AnswerKind;
  options: { id: string; title: string }[];
  /** Field of the contact that receives the answer. */
  save_to: { type: "system"; key: SystemField } | { type: "custom"; key: string } | null;
  /** Name of the answer for the conditions and texts of the flow. */
  var_key: string;
  /** Done when the answer is valid. */
  actions: Pick<SetTagNodeConfig, "mode" | "tag_id">[];
  /** Asked again with this text when the answer is not valid. */
  error_text: string;
  retries: number;
  timeout: { amount: number; unit: WaitUnit };
  no_answer_next: string;
}
export type MessageBlock = TextBlock | FileBlock | DelayBlock | CardsBlock | QuestionBlock;
export type BlockKind = MessageBlock["kind"];

export interface MessageNodeConfig {
  blocks: MessageBlock[];
  quick_replies: QuickReply[];
  next_node_key: string;
}

export const MAX_BLOCKS = 20;
export const MAX_CARDS = 10;
export const MAX_BUTTONS = 3;
export const BUTTON_TITLE = 20;
export const MAX_DELAY_SECONDS = 10;
/** The server is waiting meanwhile, so the pauses of one message have a ceiling. */
export const MAX_DELAY_TOTAL = 20;
export const MAX_RETRIES = 3;

export const ANSWERS: Record<AnswerKind, { label: string; error: string }> = {
  text: { label: "Texto", error: "Pode responder com um texto?" },
  email: { label: "E-mail", error: "Não reconheci esse e-mail. Pode escrever de novo?" },
  phone: { label: "Celular", error: "Não reconheci esse número. Escreva com o DDD, por favor." },
  choice: { label: "Múltipla escolha", error: "Escolha uma das opções, por favor." },
  number: { label: "Número", error: "Pode responder só com o número?" },
  first_name: { label: "Primeiro nome", error: "Pode escrever só o seu nome?" },
  last_name: { label: "Sobrenome", error: "Pode escrever só o seu sobrenome?" },
  url: { label: "Endereço de site", error: "Não reconheci esse endereço. Pode enviar o link de novo?" },
  image: { label: "Imagem", error: "Pode enviar uma foto?" },
  date: { label: "Data", error: "Não reconheci a data. Escreva como 25/08/2027." },
  datetime: { label: "Data e hora", error: "Não reconheci a data e a hora. Escreva como 25/08/2027 14:30." },
};

/** What a channel accepts from a file. */
const WHATSAPP_FILES: Record<FileKind, { allowed: string[]; hint: string }> = {
  image: { allowed: ["png", "jpg", "jpeg"], hint: "O WhatsApp aceita imagens em PNG ou JPG." },
  video: { allowed: ["mp4", "3gp"], hint: "O WhatsApp aceita vídeos em MP4 ou 3GP." },
  audio: { allowed: ["mp3", "m4a", "aac", "ogg", "amr"], hint: "O WhatsApp aceita áudios em MP3, M4A, AAC, OGG ou AMR." },
  document: { allowed: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt"], hint: "O WhatsApp aceita PDF, Word, Excel, PowerPoint ou TXT." },
};
export const fileRules = (channel: FlowChannel | undefined, kind: FileKind) =>
  channel === "instagram" ? INSTAGRAM_FILES[kind] : WHATSAPP_FILES[kind];

export const newId = () => crypto.randomUUID().slice(0, 8);
export const newButton = (): MessageButton => ({ id: newId(), title: "", action: "step", next_node_key: "" });
export const newCard = (): MessageCard => ({ id: newId(), title: "", subtitle: "", image: "", buttons: [] });

export function newBlock(kind: BlockKind): MessageBlock {
  const id = newId();
  switch (kind) {
    case "text": return { id, kind, text: "", buttons: [] };
    case "delay": return { id, kind, seconds: 3 };
    case "card": return { id, kind, cards: [newCard()] };
    case "gallery": return { id, kind, text: "", cards: [newCard(), newCard()] };
    case "question":
      return {
        id, kind, text: "", answer: "text", options: [], save_to: null, var_key: "", actions: [],
        error_text: "", retries: 2, timeout: { amount: 30, unit: "minutes" }, no_answer_next: "",
      };
    default: return { id, kind, url: "", filename: "" };
  }
}

/** Reads a saved config without trusting its shape. */
export function messageOf(config: Record<string, unknown>): MessageNodeConfig {
  const { blocks, quick_replies, next_node_key } = config as Partial<MessageNodeConfig>;
  return {
    blocks: Array.isArray(blocks) ? blocks.filter((block) => block && typeof block === "object") : [],
    quick_replies: Array.isArray(quick_replies) ? quick_replies : [],
    next_node_key: typeof next_node_key === "string" ? next_node_key : "",
  };
}

export function buttonsOf(block: MessageBlock): MessageButton[] {
  if (block.kind === "text") return block.buttons ?? [];
  if (block.kind === "card" || block.kind === "gallery") return (block.cards ?? []).flatMap((card) => card.buttons ?? []);
  return [];
}

/** Everything that can be tapped to go to a step. */
export const choicesOf = (config: MessageNodeConfig): QuickReply[] =>
  [...config.blocks.flatMap(buttonsOf).filter((button) => button.action === "step"), ...config.quick_replies];

/** Whether the block ends waiting for a tap, instead of going on by itself. */
export function waitsForChoice(config: MessageNodeConfig): boolean {
  const lastQuestion = config.blocks.findLastIndex((block) => block.kind === "question");
  return config.quick_replies.length > 0 ||
    config.blocks.slice(lastQuestion + 1).some((block) => buttonsOf(block).some(({ action }) => action === "step"));
}

// ---- Exits, with the same ids as the rest of the board ----

export function messageSlots(raw: Record<string, unknown>): { id: string; label: string; target: string }[] {
  const config = messageOf(raw);
  return [
    ...choicesOf(config).map(({ id, title, next_node_key }) => ({ id: `button:${id}`, label: title, target: next_node_key })),
    ...config.blocks.flatMap((block) => block.kind === "question"
      ? [{ id: `none:${block.id}`, label: "Se não responder", target: block.no_answer_next }] : []),
    ...(waitsForChoice(config) ? [] : [{ id: "next", label: "Próximo passo", target: config.next_node_key }]),
  ];
}

const mapButtons = (block: MessageBlock, change: (button: MessageButton) => MessageButton): MessageBlock => {
  if (block.kind === "text") return { ...block, buttons: (block.buttons ?? []).map(change) };
  if (block.kind === "card" || block.kind === "gallery") {
    return { ...block, cards: (block.cards ?? []).map((card) => ({ ...card, buttons: (card.buttons ?? []).map(change) })) };
  }
  return block;
};

/** Points one exit somewhere else. Null when the exit does not exist. */
export function connectSlot(raw: Record<string, unknown>, slot: string, target: string): Record<string, unknown> | null {
  const config = messageOf(raw);
  if (slot === "next") return { next_node_key: target };
  const [kind, id] = [slot.slice(0, slot.indexOf(":")), slot.slice(slot.indexOf(":") + 1)];
  if (kind === "none") {
    if (!config.blocks.some((block) => block.id === id && block.kind === "question")) return null;
    return { blocks: config.blocks.map((block) => block.id === id ? { ...block, no_answer_next: target } : block) };
  }
  if (kind !== "button" || !choicesOf(config).some((choice) => choice.id === id)) return null;
  const point = <T extends QuickReply>(choice: T): T => (choice.id === id ? { ...choice, next_node_key: target } : choice);
  return { blocks: config.blocks.map((block) => mapButtons(block, point)), quick_replies: config.quick_replies.map(point) };
}

/** The config without any exit to a step that was removed, or null when none led there. */
export function unlinkMessage(raw: Record<string, unknown>, deleted: string): Record<string, unknown> | null {
  const { blocks, quick_replies, next_node_key } = messageOf(raw);
  const point = <T extends QuickReply>(choice: T): T => (choice.next_node_key === deleted ? { ...choice, next_node_key: "" } : choice);
  const next = {
    ...raw,
    blocks: blocks.map((block) => block.kind === "question"
      ? { ...block, no_answer_next: block.no_answer_next === deleted ? "" : block.no_answer_next }
      : mapButtons(block, point)),
    quick_replies: quick_replies.map(point),
    next_node_key: next_node_key === deleted ? "" : next_node_key,
  };
  return JSON.stringify(next) === JSON.stringify({ ...raw, blocks, quick_replies, next_node_key }) ? null : next;
}

/** A copy must not share ids: a tap on the original would count for it. */
export function withFreshIds(raw: Record<string, unknown>): Record<string, unknown> {
  const { blocks, quick_replies, next_node_key } = messageOf(raw);
  return {
    next_node_key,
    quick_replies: quick_replies.map((reply) => ({ ...reply, id: newId() })),
    blocks: blocks.map((block) => {
      const copy = { ...mapButtons(block, (button) => ({ ...button, id: newId() })), id: newId() };
      if (copy.kind === "question") return { ...copy, options: copy.options.map((option) => ({ ...option, id: newId() })) };
      if (copy.kind === "card" || copy.kind === "gallery") return { ...copy, cards: copy.cards.map((card) => ({ ...card, id: newId() })) };
      return copy;
    }),
  };
}

// ---- Older steps, one content each ----

/**
 * The same step written as a message, for the editor. The published version is
 * not touched. Null when it has something the message does not (a footer).
 */
export function upgradeToMessage(node_type: string, cfg: Record<string, unknown>, channel?: FlowChannel): MessageNodeConfig | null {
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  const message = (block: MessageBlock, rest: Partial<MessageNodeConfig> = {}): MessageNodeConfig => ({
    blocks: [block], quick_replies: [], next_node_key: str(cfg.next_node_key), ...rest,
  });
  switch (node_type) {
    case "send_message": return message({ id: "texto", kind: "text", text: str(cfg.text), buttons: [] });
    case "send_buttons": {
      if (str(cfg.header_text).trim() || str(cfg.footer_text).trim()) return null;
      const choices = (Array.isArray(cfg.buttons) ? cfg.buttons : []).map((button: Record<string, unknown>) => ({
        id: str(button.reply_id), title: str(button.title), next_node_key: str(button.next_node_key),
      }));
      const instagram = channel === "instagram";
      return message(
        { id: "texto", kind: "text", text: str(cfg.text), buttons: instagram ? [] : choices.map((choice) => ({ ...choice, action: "step" as const })) },
        instagram ? { quick_replies: choices } : {},
      );
    }
    case "send_media": {
      const kind = str(cfg.media_type);
      if (kind !== "image" && kind !== "video" && kind !== "document") return null;
      return message({ id: "arquivo", kind, url: str(cfg.media_url), filename: str(cfg.filename), caption: str(cfg.caption) });
    }
    case "collect_input":
      return message({ ...(newBlock("question") as QuestionBlock), id: "pergunta", text: str(cfg.prompt_text), var_key: str(cfg.var_key), timeout: { amount: 23, unit: "hours" } });
    default: return null;
  }
}

/** One line about what the message says. */
export function messageSummary(raw: Record<string, unknown>): string {
  const { blocks } = messageOf(raw);
  for (const block of blocks) {
    if ("text" in block && block.text?.trim()) return block.text;
    if (block.kind === "card" || block.kind === "gallery") {
      const title = block.cards?.find((card) => card.title.trim())?.title;
      if (title) return title;
    }
    if ("filename" in block && block.filename) return block.filename;
  }
  return "";
}

// ---- What the channel would refuse ----

export const validSite = (url: string | undefined) => {
  try {
    const { protocol, hostname } = new URL((url ?? "").trim());
    return (protocol === "https:" || protocol === "http:") && hostname.includes(".");
  } catch {
    return false;
  }
};

/** Longest text of a content, and how to count it. */
export function textLimit(channel: FlowChannel | undefined, withButtons: boolean): { max: number; count: (text: string) => number } {
  if (channel !== "instagram") return { max: withButtons ? 1024 : 4096, count: (text) => text.length };
  return withButtons ? { max: 640, count: (text) => text.length } : { max: INSTAGRAM_TEXT_BYTES, count: textBytes };
}

export interface MessageProblem { severity: "error" | "warning"; field: string; message: string }

export function messageProblems(raw: Record<string, unknown>, channel: FlowChannel, steps: Set<string>): MessageProblem[] {
  const out: MessageProblem[] = [];
  const config = messageOf(raw);
  const { blocks, quick_replies: replies } = config;
  const instagram = channel === "instagram";
  const app = instagram ? "Instagram" : "WhatsApp";
  const error = (field: string, message: string) => out.push({ severity: "error", field, message });

  const text = (field: string, value: string | undefined, what: string, withButtons = false) => {
    const { max, count } = textLimit(channel, withButtons);
    if (!value?.trim()) error(field, `Escreva ${what}.`);
    else if (count(value) > max) {
      error(field, `O texto passa do limite do ${app} (${max.toLocaleString("pt-BR")} caracteres${withButtons ? " quando há botões" : instagram ? "; letras com acento contam em dobro" : ""}). Divida em dois textos.`);
    }
  };
  const target = (field: string, key: string, what: string) => {
    if (!key) error(field, `Escolha o que acontece ${what}.`);
    else if (!steps.has(key)) error(field, `O passo escolhido ${what} não existe mais.`);
  };
  const titles = (field: string, items: { title: string }[], what: string) => {
    const seen = new Set<string>();
    for (const { title } of items) {
      const key = title?.trim().toLowerCase();
      if (!key) error(field, `Escreva o texto de cada ${what}.`);
      else if (title.length > BUTTON_TITLE) error(field, `O texto "${title}" passa de ${BUTTON_TITLE} caracteres.`);
      else if (seen.has(key)) error(field, `Há dois textos iguais: "${title}". Use um diferente para cada ${what}.`);
      seen.add(key);
    }
  };
  const buttons = (field: string, list: MessageButton[]) => {
    if (list.length > MAX_BUTTONS) error(field, `O ${app} aceita até ${MAX_BUTTONS} botões por mensagem.`);
    titles(field, list, "botão");
    for (const button of list) {
      if (button.action === "url") {
        if (!validSite(button.url)) error(field, `Informe o endereço completo do botão "${button.title}", começando com https://.`);
        else if (/\{\{/.test(button.url!)) error(field, "O endereço do botão não aceita dados do contato.");
      } else target(field, button.next_node_key, button.title?.trim() ? `no botão "${button.title}"` : "no botão sem texto");
    }
    if (!instagram && list.length > 1 && list.some(({ action }) => action === "url")) {
      error(field, "No WhatsApp, o botão que abre um site vai sozinho na mensagem. Coloque os outros botões em outro texto.");
    }
  };

  if (blocks.length === 0) error("blocks", "Adicione um conteúdo à mensagem.");
  else if (blocks.every(({ kind }) => kind === "delay")) error("blocks", "Adicione um conteúdo além do atraso.");
  if (blocks.length > MAX_BLOCKS) error("blocks", `Uma mensagem aceita até ${MAX_BLOCKS} conteúdos. Continue em outro bloco.`);
  const paused = blocks.reduce((sum, block) => sum + (block.kind === "delay" ? Number(block.seconds) || 0 : 0), 0);
  if (paused > MAX_DELAY_TOTAL) error("blocks", `Os atrasos da mensagem somam mais de ${MAX_DELAY_TOTAL} segundos. Para esperar mais, use o bloco Esperar.`);

  blocks.forEach((block, i) => {
    const at = `blocks.${i}`;
    switch (block.kind) {
      case "text":
        text(`${at}.text`, block.text, "o texto da mensagem", buttonsOf(block).length > 0);
        buttons(`${at}.buttons`, block.buttons ?? []);
        break;
      case "delay":
        if (!Number.isInteger(block.seconds) || block.seconds < 1 || block.seconds > MAX_DELAY_SECONDS) {
          error(`${at}.seconds`, `O atraso vai de 1 a ${MAX_DELAY_SECONDS} segundos.`);
        }
        break;
      case "image": case "video": case "audio": case "document": {
        const rule = fileRules(channel, block.kind);
        if (!block.url?.trim()) error(`${at}.url`, "Escolha o arquivo da mensagem.");
        else if (!rule.allowed.includes(fileExtension(block.url))) error(`${at}.url`, rule.hint);
        if (block.caption?.trim()) {
          if (instagram) error(`${at}.caption`, "O Instagram não aceita legenda. Envie o texto em outro conteúdo.");
          else if (block.kind === "audio") error(`${at}.caption`, "Áudio não aceita legenda.");
          else if (block.caption.length > 1024) error(`${at}.caption`, "A legenda passa de 1.024 caracteres.");
        }
        break;
      }
      case "card": case "gallery": cards(block, at); break;
      case "question": question(block, at); break;
      default: error(at, "Este conteúdo não existe.");
    }
  });

  function cards(block: CardsBlock, at: string) {
    const list = block.cards ?? [];
    const gallery = block.kind === "gallery";
    const name = (i: number) => (gallery ? `cartão ${i + 1}` : "cartão");
    if (gallery && (list.length < 2 || list.length > MAX_CARDS)) error(`${at}.cards`, `A galeria tem de 2 a ${MAX_CARDS} cartões.`);
    if (!gallery && list.length !== 1) error(`${at}.cards`, "Complete o cartão.");
    if (gallery && !instagram) {
      if (!block.text?.trim()) error(`${at}.text`, "O WhatsApp pede um texto acima da galeria.");
      else if (block.text.length > 1024) error(`${at}.text`, "O texto acima da galeria passa de 1.024 caracteres.");
      const shape = (card: MessageCard) => (card.buttons ?? []).map(({ action }) => action).join();
      if (new Set(list.map(shape)).size > 1) error(`${at}.cards`, "No WhatsApp, todos os cartões da galeria precisam ter a mesma quantidade e o mesmo tipo de botão.");
    }
    list.forEach((card, i) => {
      const field = `${at}.cards.${i}`;
      if (!card.title?.trim()) error(`${field}.title`, `Escreva o título do ${name(i)}.`);
      if (card.title?.length > 80) error(`${field}.title`, `O título do ${name(i)} passa de 80 caracteres.`);
      if (card.subtitle?.length > 80) error(`${field}.subtitle`, `A descrição do ${name(i)} passa de 80 caracteres.`);
      const rule = fileRules(channel, "image");
      if (card.image && !rule.allowed.includes(fileExtension(card.image))) error(`${field}.image`, rule.hint);
      if (!card.image && gallery && !instagram) error(`${field}.image`, `Escolha a imagem do ${name(i)}.`);
      if (!card.image && !card.subtitle?.trim() && !card.buttons?.length) error(field, `O ${name(i)} precisa de imagem, descrição ou botão.`);
      if (!instagram && !card.buttons?.length) error(`${field}.buttons`, `No WhatsApp, o ${name(i)} precisa de um botão.`);
      buttons(`${field}.buttons`, card.buttons ?? []);
    });
  }

  function question(block: QuestionBlock, at: string) {
    const choice = block.answer === "choice";
    const options = block.options ?? [];
    if (!ANSWERS[block.answer]) error(`${at}.answer`, "Escolha o tipo da resposta.");
    text(`${at}.text`, block.text, "a pergunta", choice && !instagram);
    if (block.error_text) text(`${at}.error_text`, block.error_text, "o texto de erro", choice && !instagram);
    if (choice) {
      const max = instagram ? INSTAGRAM_MAX_OPTIONS : 10;
      if (options.length === 0) error(`${at}.options`, "Adicione as opções da pergunta.");
      if (options.length > max) error(`${at}.options`, `O ${app} aceita até ${max} opções.`);
      titles(`${at}.options`, options, "opção");
    }
    if (block.var_key && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(block.var_key)) {
      error(`${at}.var_key`, "O nome da resposta só aceita letras sem acento, números e _.");
    }
    if (block.save_to && !block.save_to.key) error(`${at}.save_to`, "Escolha o campo que recebe a resposta.");
    if (!instagram && block.save_to?.type === "system" && block.save_to.key === "phone") {
      error(`${at}.save_to`, "No WhatsApp, o telefone do contato é o da própria conversa. Salve em um campo do usuário.");
    }
    if (block.actions?.some(({ tag_id }) => !tag_id)) error(`${at}.actions`, "Escolha a etiqueta da ação.");
    if (!Number.isInteger(block.retries) || block.retries < 0 || block.retries > MAX_RETRIES) error(`${at}.retries`, `A pergunta pode ser repetida até ${MAX_RETRIES} vezes.`);
    const ms = waitDurationMs(block.timeout ?? {});
    if (ms === null) error(`${at}.timeout`, "O prazo da resposta vai de 1 minuto a 30 dias.");
    else if (ms >= 24 * 3_600_000 && block.no_answer_next) {
      out.push({ severity: "warning", field: `${at}.timeout`, message: `O ${app} só aceita mensagens do fluxo até 24 horas depois da última mensagem da pessoa. Com este prazo, a mensagem de "Se não responder" não é entregue.` });
    }
    if (block.no_answer_next && !steps.has(block.no_answer_next)) error(`${at}.no_answer_next`, "O passo de \"Se não responder\" não existe mais.");
  }

  if (replies.length > 0) {
    if (!instagram) error("quick_replies", "Respostas rápidas só existem no Instagram. No WhatsApp, use botões.");
    if (replies.length > INSTAGRAM_MAX_OPTIONS) error("quick_replies", `O Instagram aceita até ${INSTAGRAM_MAX_OPTIONS} respostas rápidas.`);
    titles("quick_replies", replies, "resposta rápida");
    for (const reply of replies) target("quick_replies", reply.next_node_key, reply.title?.trim() ? `na resposta "${reply.title}"` : "na resposta sem texto");
    const last = blocks.at(-1);
    if (last?.kind !== "text" || last.buttons?.length) error("quick_replies", "As respostas rápidas ficam embaixo de um texto sem botões. Coloque esse texto por último.");
  }
  if (config.next_node_key && !waitsForChoice(config) && !steps.has(config.next_node_key)) error("next_node_key", "O próximo passo não existe mais.");
  return out;
}
