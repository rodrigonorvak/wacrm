/**
 * Save-time validation for flows.
 *
 * Run before activation (not on every draft save) — drafts are
 * intentionally allowed to be incomplete so users can save progress
 * mid-build. The builder calls these from BOTH client (so the user
 * sees issues live) and server (so a broken POST/PUT can't slip in
 * via direct API call).
 *
 * Three rule categories:
 *   1. Trigger sanity — keyword flows need keywords, etc.
 *   2. Graph integrity — entry node exists, all next_node_key
 *      references resolve, no unreachable nodes, non-terminal nodes
 *      have an outgoing edge.
 *   3. Meta API limits — button title ≤20 chars, ≤3 buttons per
 *      send_buttons, ≤10 list rows total, ≤24 chars per list row
 *      title. Mirrors the runtime checks inside
 *      `src/lib/whatsapp/meta-api.ts` so save-time and send-time
 *      can never disagree.
 *
 * Issues carry enough field info that the builder can highlight the
 * exact input that triggered them. Node-scoped issues include
 * `node_key`; trigger-scoped use `scope: 'trigger'`.
 */

import { INTERACTIVE_LIMITS } from "@/lib/whatsapp/meta-api";
import {
  fileExtension,
  INSTAGRAM_FILES,
  INSTAGRAM_MAX_OPTIONS,
  INSTAGRAM_OPTION_LENGTH,
  INSTAGRAM_TEXT_BYTES,
  textBytes,
} from "@/lib/instagram/constants";
import {
  WAIT_MAX_DAYS,
  waitDurationMs,
  type ConditionSubject,
  type AdTriggerConfig,
  type ContactDateTriggerConfig,
  type TagTriggerConfig,
  type FlowTrigger,
  type FlowTriggerType,
  type RefLinkTriggerConfig,
  type StoryReplyTriggerConfig,
  type InstagramCommentTriggerConfig,
  type WaitNodeConfig,
} from "./types";
import { messageOf, messageProblems, messageSlots, waitsForChoice, type MessageBlock } from "./message";
import { conditionReady, conditionsOf, dateReady, isContactTrigger } from "./contact-trigger";
import { flowTriggers } from "./triggers";

export interface ValidationIssue {
  severity: "error" | "warning";
  scope: "flow" | "trigger" | "node";
  /** Stable node_key the issue is attached to, when scope === 'node'. */
  node_key?: string;
  /** The trigger the issue is about, when scope === 'trigger'. */
  trigger_id?: string;
  /** Dotted path to the bad field, e.g. 'buttons.0.title'. */
  field?: string;
  message: string;
}

interface FlowInput {
  /** WhatsApp when missing. */
  channel?: "whatsapp" | "instagram";
  name: string;
  trigger_type: FlowTriggerType;
  trigger_config: Record<string, unknown>;
  triggers?: FlowTrigger[];
  entry_node_id: string | null;
}

interface NodeInput {
  node_key: string;
  node_type: string;
  config: Record<string, unknown>;
}

export function validateFlowForActivation(
  flow: FlowInput,
  nodes: NodeInput[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const channel = flow.channel ?? "whatsapp";

  // ---- name ----
  if (!flow.name || !flow.name.trim()) {
    issues.push({
      severity: "error",
      scope: "flow",
      field: "name",
      message: "Informe o nome do fluxo.",
    });
  }

  // ---- trigger ----
  const triggers = flowTriggers(flow);
  if (triggers.length === 0) {
    issues.push({ severity: "error", scope: "trigger", message: "Escolha o que começa o fluxo." });
  }
  for (const { id, type, config } of triggers) {
    issues.push(...validateTrigger(type, config).map((issue) => ({ ...issue, trigger_id: id })));
  }

  // ---- graph integrity ----
  if (!flow.entry_node_id) {
    issues.push({
      severity: "error",
      scope: "flow",
      field: "entry_node_id",
      message: "Escolha a etapa inicial antes de ativar.",
    });
  }

  const keys = new Set(nodes.map((n) => n.node_key));
  if (nodes.length === 0) {
    issues.push({
      severity: "error",
      scope: "flow",
      message: "O fluxo precisa de pelo menos uma etapa antes de ativar.",
    });
  }

  if (flow.entry_node_id && !keys.has(flow.entry_node_id)) {
    issues.push({
      severity: "error",
      scope: "flow",
      field: "entry_node_id",
      message: `A etapa inicial "${flow.entry_node_id}" não existe.`,
    });
  }

  // Duplicate node_key (the DB UNIQUE constraint catches this on save
  // too, but surfacing it client-side gives a friendlier error path).
  const seen = new Set<string>();
  for (const n of nodes) {
    if (seen.has(n.node_key)) {
      issues.push({
        severity: "error",
        scope: "node",
        node_key: n.node_key,
        message: `Etapa com identificador repetido: "${n.node_key}".`,
      });
    }
    seen.add(n.node_key);
  }

  // Per-node rules (Meta limits + dead-end + edge resolution).
  for (const n of nodes) {
    issues.push(...validateNode(n, keys, channel));
    if (channel === "instagram") issues.push(...validateInstagramNode(n));
  }

  if (triggers.some(({ type }) => type === "instagram_comment" || type === "instagram_live_comment") && flow.entry_node_id) {
    issues.push(...validateAfterComment(flow.entry_node_id, nodes));
  }

  issues.push(...validateEndlessMessages(nodes));

  // Reachability — every non-orphan node must be reachable from the
  // entry. Done after per-node validation so we don't double-report
  // when a node has bad config AND is unreachable.
  if (flow.entry_node_id && keys.has(flow.entry_node_id)) {
    const reached = reachableFromEntry(flow.entry_node_id, nodes);
    for (const n of nodes) {
      if (!reached.has(n.node_key)) {
        issues.push({
          severity: "warning",
          scope: "node",
          node_key: n.node_key,
          message: "Nada leva até esta etapa: ela não é alcançada a partir do início.",
        });
      }
    }
  }

  return issues;
}

// ============================================================
// Trigger
// ============================================================

function validateTrigger(
  trigger_type: FlowInput["trigger_type"],
  trigger_config: Record<string, unknown>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const error = (field: string, message: string) =>
    issues.push({ severity: "error", scope: "trigger", field: `trigger_config.${field}`, message });

  if (trigger_type === "keyword" && trigger_config.mode === "intent") {
    if (typeof trigger_config.intent !== "string" || !trigger_config.intent.trim()) {
      error("intent", "Descreva o que a pessoa quer quando escreve.");
    }
  } else if (trigger_type === "keyword") {
    const keywords = Array.isArray(trigger_config.keywords)
      ? (trigger_config.keywords as unknown[])
      : null;
    if (!keywords || keywords.length === 0) {
      issues.push({
        severity: "error",
        scope: "trigger",
        field: "trigger_config.keywords",
        message: "O gatilho por palavra-chave precisa de pelo menos uma palavra-chave.",
      });
    } else {
      // Empty / whitespace-only keywords are silent no-ops at match
      // time — call them out so the user doesn't think they configured
      // a keyword that never fires.
      const blanks = keywords.filter(
        (k) => typeof k !== "string" || !k.trim(),
      ).length;
      if (blanks > 0) {
        issues.push({
          severity: "warning",
          scope: "trigger",
          field: "trigger_config.keywords",
          message: `${blanks} ${blanks === 1 ? "palavra-chave está vazia e não vai" : "palavras-chave estão vazias e não vão"} funcionar.`,
        });
      }
    }
  }
  if (trigger_type === "instagram_comment") {
    const cfg = trigger_config as Partial<InstagramCommentTriggerConfig>;
    if (cfg.posts !== "any" && cfg.posts !== "next" && !cfg.media?.length) {
      error("media", "Escolha a publicação que o fluxo vai acompanhar.");
    }
    const noWords = !cfg.keywords?.some((word) => word.trim());
    if (noWords && cfg.words !== "any") {
      error("keywords", "Escreva a palavra que a pessoa precisa comentar.");
    } else if (noWords && cfg.also_dm) {
      error("keywords", "Para começar também pelo Direct, escreva a palavra que a pessoa vai enviar.");
    }
  }
  if (trigger_type === "instagram_live_comment") {
    const cfg = trigger_config as Partial<InstagramCommentTriggerConfig>;
    if (cfg.words !== "any" && !cfg.keywords?.some((word) => word.trim())) {
      error("keywords", "Escreva a palavra que a pessoa precisa comentar no ao vivo.");
    }
  }
  if (trigger_type === "instagram_story_reply") {
    const cfg = trigger_config as StoryReplyTriggerConfig;
    if (cfg.stories === "chosen" && !cfg.media?.length) error("media", "Escolha o story que o fluxo vai acompanhar.");
  }
  if (trigger_type === "instagram_ref_link") {
    const { ref } = trigger_config as Partial<RefLinkTriggerConfig>;
    // Instagram delivers only these characters.
    if (!ref || !/^[A-Za-z0-9_=-]{1,100}$/.test(ref)) {
      error("ref", "No código do link, use só letras sem acento, números, hífen ou sublinhado.");
    }
  }
  if (trigger_type === "instagram_ad") {
    const { ads, ad_ids } = trigger_config as Partial<AdTriggerConfig>;
    if (ads === "chosen" && !ad_ids?.length) error("ad_ids", "Informe o número do anúncio.");
  }
  if (trigger_type === "custom_field_changed" && !trigger_config.field_id) error("field_id", "Escolha o campo que o fluxo vai acompanhar.");
  if (trigger_type === "system_field_changed" && !trigger_config.field) error("field", "Escolha o campo que o fluxo vai acompanhar.");
  if (trigger_type === "tag_added" || trigger_type === "tag_removed") {
    const { tags, tag_ids } = trigger_config as Partial<TagTriggerConfig>;
    if (tags === "chosen" && !tag_ids?.length) error("tag_ids", "Escolha a etiqueta.");
  }
  if (trigger_type === "contact_date" && !dateReady(trigger_config as Partial<ContactDateTriggerConfig>)) {
    error("field_id", "Escolha a data do contato, quantos dias e o horário.");
  }
  if (isContactTrigger(trigger_type) && !conditionsOf(trigger_config).every(conditionReady)) {
    error("conditions", "Complete as condições ou remova a que ficou vazia.");
  }
  // first_inbound_message has no config.

  return issues;
}

/**
 * Instagram allows ONE message for a comment, and tells who the person is
 * only after they write. So the first message has to be a question, and
 * nothing that depends on an answer can come before it.
 */
function validateAfterComment(entry: string, nodes: NodeInput[]): ValidationIssue[] {
  const byKey = new Map(nodes.map((node) => [node.node_key, node]));
  const found = new Map<string, string>();
  const seen = new Set<string>();
  const walk = (key: string, spent: boolean) => {
    const node = byKey.get(key);
    if (!node || seen.has(`${key}|${spent}`)) return;
    seen.add(`${key}|${spent}`);
    const { node_type: type, config } = node;
    if (type === "condition" && (config as { subject?: string }).subject === "instagram_follows") {
      found.set(key, "O Instagram só informa quem segue depois que a pessoa responde. Coloque antes uma mensagem com botão.");
      return;
    }
    const sends = ["message", "send_message", "send_media", "send_buttons", "send_list", "collect_input"].includes(type);
    if (sends && spent) {
      found.set(key, "Depois de um comentário, o Instagram só libera uma mensagem até a pessoa responder. Use botões ou uma pergunta na mensagem anterior.");
      return;
    }
    if (type === "message") {
      const { blocks } = messageOf(config);
      const answer = blocks.findIndex((block) => block.kind === "question" || asks(block));
      const upTo = (answer < 0 ? blocks : blocks.slice(0, answer + 1)).filter(({ kind }) => kind !== "delay");
      if (upTo.some(({ kind }) => kind !== "text" && kind !== "question")) {
        found.set(key, "A primeira mensagem depois do comentário precisa ser um texto ou uma pergunta. Envie o resto depois que a pessoa responder.");
      } else if (upTo.length > 1 || (answer >= 0 && blocks[answer].kind === "text" && answer < blocks.length - 1)) {
        found.set(key, "Depois de um comentário, o Instagram só libera uma mensagem até a pessoa responder. Deixe um só texto com botão ou pergunta e mande o resto no passo seguinte.");
      }
      if (answer >= 0 || waitsForChoice(messageOf(config))) return;
      for (const { target } of messageSlots(config)) if (target) walk(target, true);
      return;
    }
    if (type === "send_media") {
      found.set(key, "A primeira mensagem depois do comentário precisa ser de texto. Envie o arquivo depois que a pessoa responder.");
      return;
    }
    // The answer opens the conversation: from here on everything is allowed.
    if (["send_buttons", "send_list", "collect_input"].includes(type)) return;
    for (const next of outgoingEdges(node)) walk(next, spent || sends || type === "wait");
  };
  walk(entry, false);
  return [...found].map(([node_key, message]) => ({ severity: "error", scope: "node", node_key, message }));
}

/** Has a button that leads to a step. */
const asks = (block: MessageBlock) => block.kind === "text" && (block.buttons ?? []).some(({ action }) => action === "step");

/** Messages in a circle with nothing to wait for would flood the person. */
function validateEndlessMessages(nodes: NodeInput[]): ValidationIssue[] {
  const byKey = new Map(nodes.map((node) => [node.node_key, node]));
  const goesOn = (node: NodeInput): string[] => {
    if (["start", "send_message", "send_media", "set_tag", "condition"].includes(node.node_type)) return outgoingEdges(node);
    if (node.node_type !== "message") return [];
    const config = messageOf(node.config);
    return config.next_node_key && !waitsForChoice(config) && !config.blocks.some(({ kind }) => kind === "question") ? [config.next_node_key] : [];
  };
  return nodes.filter((node) => {
    if (node.node_type !== "message") return false;
    const seen = new Set<string>();
    const queue = goesOn(node);
    while (queue.length > 0) {
      const key = queue.pop()!;
      if (key === node.node_key) return true;
      if (seen.has(key)) continue;
      seen.add(key);
      const next = byKey.get(key);
      if (next) queue.push(...goesOn(next));
    }
    return false;
  }).map(({ node_key }) => ({
    severity: "error", scope: "node", node_key, field: "next_node_key",
    message: "Esta mensagem volta para ela mesma sem esperar a pessoa. Coloque um botão, uma pergunta ou o bloco Esperar no caminho.",
  }));
}

// ============================================================
// Per-node
// ============================================================

/** What Instagram would refuse at send time, caught before publishing. */
function validateInstagramNode(node: NodeInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (field: string | undefined, message: string) =>
    issues.push({
      severity: "error",
      scope: "node",
      node_key: node.node_key,
      field,
      message,
    });
  const cfg = node.config as {
    text?: string;
    prompt_text?: string;
    header_text?: string;
    footer_text?: string;
    media_type?: string;
    media_url?: string;
    caption?: string;
  };

  if (node.node_type === "send_list") {
    error(undefined, "O Instagram não tem mensagem com lista. Use a mensagem com botões.");
  }
  if (["send_message", "send_buttons", "collect_input"].includes(node.node_type)) {
    const field = node.node_type === "collect_input" ? "prompt_text" : "text";
    const text = [cfg.header_text, cfg[field], cfg.footer_text]
      .filter(Boolean)
      .join("\n\n");
    if (textBytes(text) > INSTAGRAM_TEXT_BYTES) {
      error(field, "O texto passa do limite do Instagram (1.000 caracteres; letras com acento contam em dobro). Divida em duas mensagens.");
    }
  }
  if (node.node_type === "send_media") {
    const rule = INSTAGRAM_FILES[cfg.media_type ?? ""];
    if (rule && cfg.media_url?.trim() && !rule.allowed.includes(fileExtension(cfg.media_url))) {
      error("media_url", rule.hint);
    }
    if (cfg.caption?.trim()) {
      error("caption", "O Instagram não aceita legenda. Envie o texto em outra mensagem.");
    }
  }
  return issues;
}

function validateNode(
  node: NodeInput,
  knownKeys: Set<string>,
  channel: NonNullable<FlowInput["channel"]>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  switch (node.node_type) {
    case "message":
      for (const problem of messageProblems(node.config, channel, knownKeys)) {
        issues.push({ scope: "node", node_key: node.node_key, ...problem });
      }
      break;

    case "start": {
      const cfg = node.config as { next_node_key?: string };
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois do início.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `O início aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "send_message": {
      const cfg = node.config as { text?: string; next_node_key?: string };
      if (!cfg.text?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "text",
          message: "Escreva o texto da mensagem.",
        });
      }
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois do envio da mensagem.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `O envio de mensagem aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "send_media": {
      const cfg = node.config as {
        media_type?: "image" | "video" | "document";
        media_url?: string;
        caption?: string;
        next_node_key?: string;
      };
      if (
        !cfg.media_type ||
        !["image", "video", "document"].includes(cfg.media_type)
      ) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "media_type",
          message: "Escolha o tipo de mídia: imagem, vídeo ou documento.",
        });
      }
      if (!cfg.media_url?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "media_url",
          message: "Envie um arquivo na etapa de mídia antes de ativar.",
        });
      }
      // Caption cap mirrors Meta's interactive body cap; documented as a
      // hard limit in the WhatsApp Cloud API media-message reference.
      if (cfg.caption && cfg.caption.length > INTERACTIVE_LIMITS.bodyMaxLength) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "caption",
          message: `A legenda passa de ${INTERACTIVE_LIMITS.bodyMaxLength} caracteres (limite do WhatsApp).`,
        });
      }
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois do envio de mídia.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `O envio de mídia aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "send_buttons": {
      const cfg = node.config as {
        text?: string;
        buttons?: Array<{
          reply_id?: string;
          title?: string;
          next_node_key?: string;
        }>;
      };
      if (!cfg.text?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "text",
          message: "Escreva o texto da mensagem com botões.",
        });
      }
      const btns = cfg.buttons ?? [];
      if (btns.length < 1) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "buttons",
          message: "Adicione pelo menos um botão.",
        });
      }
      const instagram = channel === "instagram";
      const maxButtons = instagram ? INSTAGRAM_MAX_OPTIONS : INTERACTIVE_LIMITS.maxButtons;
      const maxTitle = instagram ? INSTAGRAM_OPTION_LENGTH : INTERACTIVE_LIMITS.buttonTitleMaxLength;
      const channelName = instagram ? "Instagram" : "WhatsApp";
      if (btns.length > maxButtons) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "buttons",
          message: `O ${channelName} aceita no máximo ${maxButtons} botões por mensagem.`,
        });
      }
      const seenIds = new Set<string>();
      btns.forEach((b, i) => {
        const field = `buttons.${i}`;
        if (!b.reply_id?.trim()) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.reply_id`,
            message: `O botão ${i + 1} precisa de um identificador de resposta.`,
          });
        } else if (seenIds.has(b.reply_id)) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.reply_id`,
            message: `Identificador de resposta repetido nos botões: "${b.reply_id}".`,
          });
        }
        if (b.reply_id) seenIds.add(b.reply_id);

        if (!b.title?.trim()) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.title`,
            message: `O botão ${i + 1} precisa de um título.`,
          });
        } else if (b.title.length > maxTitle) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.title`,
            message: `O título do botão ${i + 1} passa de ${maxTitle} caracteres (limite do ${channelName}).`,
          });
        }

        if (!b.next_node_key) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.next_node_key`,
            message: `Escolha a próxima etapa do botão ${i + 1}.`,
          });
        } else if (!knownKeys.has(b.next_node_key)) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: `${field}.next_node_key`,
            message: `O botão ${i + 1} aponta para uma etapa que não existe: "${b.next_node_key}".`,
          });
        }
      });
      break;
    }

    case "send_list": {
      const cfg = node.config as {
        text?: string;
        button_label?: string;
        sections?: Array<{
          title?: string;
          rows?: Array<{
            reply_id?: string;
            title?: string;
            description?: string;
            next_node_key?: string;
          }>;
        }>;
      };
      if (!cfg.text?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "text",
          message: "Escreva o texto da mensagem com lista.",
        });
      }
      if (!cfg.button_label?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "button_label",
          message: "Escreva o texto do botão que abre a lista.",
        });
      }
      const sections = cfg.sections ?? [];
      const totalRows = sections.reduce(
        (sum, s) => sum + (s.rows?.length ?? 0),
        0,
      );
      if (totalRows < 1) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "sections",
          message: "Adicione pelo menos uma linha à lista.",
        });
      }
      if (totalRows > INTERACTIVE_LIMITS.maxListRowsTotal) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "sections",
          message: `A lista pode ter no máximo ${INTERACTIVE_LIMITS.maxListRowsTotal} linhas somando todas as seções.`,
        });
      }
      const seenIds = new Set<string>();
      sections.forEach((section, si) => {
        const rows = section.rows ?? [];
        rows.forEach((row, ri) => {
          const field = `sections.${si}.rows.${ri}`;
          if (!row.reply_id?.trim()) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.reply_id`,
              message: `A linha ${ri + 1} da seção ${si + 1} precisa de um identificador de resposta.`,
            });
          } else if (seenIds.has(row.reply_id)) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.reply_id`,
              message: `Identificador repetido nas linhas da lista: "${row.reply_id}".`,
            });
          }
          if (row.reply_id) seenIds.add(row.reply_id);

          if (!row.title?.trim()) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.title`,
              message: `A linha ${ri + 1} precisa de um título.`,
            });
          } else if (
            row.title.length > INTERACTIVE_LIMITS.listRowTitleMaxLength
          ) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.title`,
              message: `O título da linha ${ri + 1} passa de ${INTERACTIVE_LIMITS.listRowTitleMaxLength} caracteres.`,
            });
          }
          if (
            row.description &&
            row.description.length >
              INTERACTIVE_LIMITS.listRowDescriptionMaxLength
          ) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.description`,
              message: `A descrição da linha ${ri + 1} passa de ${INTERACTIVE_LIMITS.listRowDescriptionMaxLength} caracteres.`,
            });
          }
          if (!row.next_node_key) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.next_node_key`,
              message: `Escolha a próxima etapa da linha ${ri + 1}.`,
            });
          } else if (!knownKeys.has(row.next_node_key)) {
            issues.push({
              severity: "error",
              scope: "node",
              node_key: node.node_key,
              field: `${field}.next_node_key`,
              message: `A linha ${ri + 1} aponta para uma etapa que não existe: "${row.next_node_key}".`,
            });
          }
        });
      });
      break;
    }

    case "collect_input": {
      const cfg = node.config as {
        prompt_text?: string;
        var_key?: string;
        next_node_key?: string;
      };
      if (!cfg.prompt_text?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "prompt_text",
          message: "Escreva a pergunta da coleta de resposta.",
        });
      }
      if (!cfg.var_key?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "var_key",
          message: "Informe a variável que vai guardar a resposta.",
        });
      } else if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cfg.var_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "var_key",
          message: `A variável "${cfg.var_key}" só pode ter letras, números e _ e não pode começar com número.`,
        });
      }
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois da coleta de resposta.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `A coleta de resposta aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "condition": {
      const cfg = node.config as {
        subject?: ConditionSubject;
        subject_key?: string;
        operator?: "equals" | "contains" | "present" | "absent";
        value?: string;
        true_next?: string;
        false_next?: string;
      };
      const follows = cfg.subject === "instagram_follows";
      if (follows && channel !== "instagram") {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "subject",
          message: "Só dá para conferir seguidores em fluxos do Instagram.",
        });
      }
      if (!cfg.subject || !["var", "tag", "contact_field", "instagram_follows"].includes(cfg.subject)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "subject",
          message: "Escolha o que a condição deve verificar.",
        });
      }
      if (!follows && !cfg.subject_key?.trim()) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "subject_key",
          message: "Escolha a variável, a etiqueta ou o campo da condição.",
        });
      }
      if (follows) {
        // Nothing to compare: the person follows or not.
      } else if (
        !cfg.operator ||
        !["equals", "contains", "present", "absent"].includes(cfg.operator)
      ) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "operator",
          message: "Escolha o operador da condição.",
        });
      } else if (
        (cfg.operator === "equals" || cfg.operator === "contains") &&
        (cfg.value === undefined || cfg.value === "")
      ) {
        issues.push({
          severity: "warning",
          scope: "node",
          node_key: node.node_key,
          field: "value",
          message: `O operador "${cfg.operator}" costuma precisar de um valor. Vazio só combina com campos vazios.`,
        });
      }
      for (const branch of ["true_next", "false_next"] as const) {
        const key = cfg[branch];
        if (!key) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: branch,
            message: `Escolha a próxima etapa do caminho "${branch === "true_next" ? "Sim" : "Não"}".`,
          });
        } else if (!knownKeys.has(key)) {
          issues.push({
            severity: "error",
            scope: "node",
            node_key: node.node_key,
            field: branch,
            message: `O caminho "${branch === "true_next" ? "Sim" : "Não"}" da condição aponta para uma etapa que não existe: "${key}".`,
          });
        }
      }
      break;
    }

    case "set_tag": {
      const cfg = node.config as {
        mode?: "add" | "remove";
        tag_id?: string;
        next_node_key?: string;
      };
      if (!cfg.mode || !["add", "remove"].includes(cfg.mode)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "mode",
          message: "Escolha se a etiqueta deve ser adicionada ou removida.",
        });
      }
      if (!cfg.tag_id) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "tag_id",
          message: "Escolha a etiqueta.",
        });
      }
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois da etiqueta.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `A etapa de etiqueta aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "wait": {
      const cfg = node.config as Partial<WaitNodeConfig>;
      const ms = waitDurationMs(cfg);
      if (ms === null) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "amount",
          message: `Informe um tempo de espera entre 1 minuto e ${WAIT_MAX_DAYS} dias.`,
        });
      } else if (ms >= 24 * 3_600_000) {
        issues.push({
          severity: "warning",
          scope: "node",
          node_key: node.node_key,
          field: "amount",
          message:
            "O canal só aceita mensagens do fluxo até 24 horas depois da última mensagem do cliente. Com esta espera, elas só saem se ele escrever de novo.",
        });
      }
      if (!cfg.next_node_key) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: "Escolha a próxima etapa depois da espera.",
        });
      } else if (!knownKeys.has(cfg.next_node_key)) {
        issues.push({
          severity: "error",
          scope: "node",
          node_key: node.node_key,
          field: "next_node_key",
          message: `A espera aponta para uma etapa que não existe: "${cfg.next_node_key}".`,
        });
      }
      break;
    }

    case "handoff":
    case "end":
      // Terminal nodes have no outgoing edges; nothing to validate
      // beyond their existence.
      break;

    default:
      issues.push({
        severity: "error",
        scope: "node",
        node_key: node.node_key,
        message: `Tipo de etapa desconhecido: "${node.node_type}".`,
      });
  }

  return issues;
}

// ============================================================
// Reachability — BFS from the entry, follow outgoing edges per node
// ============================================================

export function reachableFromEntry(
  entryKey: string,
  nodes: NodeInput[],
): Set<string> {
  const byKey = new Map<string, NodeInput>();
  for (const n of nodes) byKey.set(n.node_key, n);

  const visited = new Set<string>();
  const queue: string[] = [entryKey];
  while (queue.length > 0) {
    const key = queue.shift() as string;
    if (visited.has(key)) continue;
    visited.add(key);
    const node = byKey.get(key);
    if (!node) continue;
    for (const next of outgoingEdges(node)) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return visited;
}

function outgoingEdges(node: NodeInput): string[] {
  switch (node.node_type) {
    case "message":
      return messageSlots(node.config).map(({ target }) => target).filter(Boolean);
    case "start":
    case "send_message":
    case "send_media":
    case "collect_input":
    case "set_tag":
    case "wait": {
      const cfg = node.config as { next_node_key?: string };
      return cfg.next_node_key ? [cfg.next_node_key] : [];
    }
    case "condition": {
      const cfg = node.config as {
        true_next?: string;
        false_next?: string;
      };
      const out: string[] = [];
      if (cfg.true_next) out.push(cfg.true_next);
      if (cfg.false_next) out.push(cfg.false_next);
      return out;
    }
    case "send_buttons": {
      const cfg = node.config as {
        buttons?: Array<{ next_node_key?: string }>;
      };
      return (cfg.buttons ?? [])
        .map((b) => b.next_node_key)
        .filter((k): k is string => !!k);
    }
    case "send_list": {
      const cfg = node.config as {
        sections?: Array<{ rows?: Array<{ next_node_key?: string }> }>;
      };
      const out: string[] = [];
      for (const s of cfg.sections ?? []) {
        for (const r of s.rows ?? []) {
          if (r.next_node_key) out.push(r.next_node_key);
        }
      }
      return out;
    }
    case "handoff":
    case "end":
    default:
      return [];
  }
}
