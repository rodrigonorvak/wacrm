/**
 * What the person sees in the chat, read from the steps themselves, so the
 * preview never shows something the flow would not send.
 */
import { showFields } from "./answers";
import { ANSWERS, buttonsOf, messageOf, type MessageBlock } from "./message";

export interface StepLike {
  node_key: string;
  node_type: string;
  config: Record<string, unknown>;
}

export type ChatLine =
  | { from: "us"; text: string; buttons?: string[]; /** Under the message, gone once answered. */ replies?: string[] }
  | { from: "cards"; cards: { title: string; subtitle: string; image: string; buttons: string[] }[] }
  | { from: "them"; text: string }
  | { from: "file"; name: string; url: string; kind: string }
  | { from: "note"; text: string };

const str = (value: unknown) => (typeof value === "string" ? value : "");
const MAX_STEPS = 60;

/**
 * Follows the first option of each question. "Follows the profile?" is
 * answered No the first time and Yes the second, to show both messages.
 */
export function conversationOf(nodes: StepLike[], entry: string | null): ChatLine[] {
  const byKey = new Map(nodes.map((node) => [node.node_key, node]));
  const lines: ChatLine[] = [];
  let saidNo = false;
  let key = entry ?? "";
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const node = byKey.get(key);
    if (!node) break;
    const cfg = node.config;
    key = str(cfg.next_node_key);
    switch (node.node_type) {
      case "message": {
        const config = messageOf(cfg);
        const say = (text: string) => lines.push({ from: "them", text });
        let picked: { title: string; next_node_key: string } | undefined;
        for (const block of config.blocks) {
          lines.push(...blockLines(block));
          if (block.kind === "question") say(block.answer === "choice" ? block.options[0]?.title || "Opção" : `Resposta: ${ANSWERS[block.answer]?.label.toLowerCase() ?? ""}`);
          picked = block.kind === "question" ? undefined : buttonsOf(block).find(({ action }) => action === "step") ?? picked;
        }
        const last = lines.at(-1);
        if (config.quick_replies.length > 0 && last?.from === "us") {
          last.replies = config.quick_replies.map(({ title }) => title);
          picked = config.quick_replies[0];
        }
        if (picked) {
          if (!picked.next_node_key) return lines;
          say(picked.title);
          key = picked.next_node_key;
        }
        break;
      }
      case "send_message":
        if (str(cfg.text).trim()) lines.push({ from: "us", text: str(cfg.text) });
        break;
      case "send_buttons": {
        const buttons = (Array.isArray(cfg.buttons) ? cfg.buttons : []) as {
          title?: string;
          next_node_key?: string;
        }[];
        lines.push({ from: "us", text: str(cfg.text), buttons: buttons.map((b) => b.title ?? "") });
        const picked = buttons[0];
        if (!picked?.next_node_key) return lines;
        lines.push({ from: "them", text: picked.title ?? "" });
        key = picked.next_node_key;
        break;
      }
      case "collect_input":
        lines.push({ from: "us", text: str(cfg.prompt_text) });
        if (key) lines.push({ from: "them", text: "Resposta da pessoa" });
        break;
      case "send_media":
        if (str(cfg.media_url)) {
          lines.push({
            from: "file",
            url: str(cfg.media_url),
            kind: str(cfg.media_type),
            name: str(cfg.filename) || "Arquivo",
          });
        }
        break;
      case "condition":
        if (cfg.subject === "instagram_follows" && !saidNo && str(cfg.false_next)) {
          saidNo = true;
          key = str(cfg.false_next);
        } else {
          key = str(cfg.true_next) || str(cfg.false_next);
        }
        break;
      case "handoff":
        lines.push({ from: "note", text: "A conversa passa para a equipe" });
        return lines;
      case "end":
        return lines;
    }
  }
  return lines;
}

function blockLines(block: MessageBlock): ChatLine[] {
  switch (block.kind) {
    case "text": return [{ from: "us", text: showFields(block.text), buttons: buttonsOf(block).map(({ title }) => title) }];
    case "question":
      return [{ from: "us", text: showFields(block.text), ...(block.answer === "choice" ? { replies: block.options.map(({ title }) => title) } : {}) }];
    case "delay": return [{ from: "note", text: `Espera ${block.seconds} ${block.seconds === 1 ? "segundo" : "segundos"}` }];
    case "card": case "gallery":
      return [
        ...(block.text?.trim() ? [{ from: "us" as const, text: showFields(block.text) }] : []),
        { from: "cards", cards: block.cards.map(({ title, subtitle, image, buttons }) => ({
          title: showFields(title), subtitle: showFields(subtitle), image, buttons: buttons.map((button) => button.title),
        })) },
      ];
    default:
      return block.url
        ? [
            { from: "file", url: block.url, kind: block.kind, name: block.filename || "Arquivo" },
            ...(block.caption?.trim() ? [{ from: "us" as const, text: showFields(block.caption) }] : []),
          ]
        : [];
  }
}
