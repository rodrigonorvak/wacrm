/**
 * Quick automation: one form that becomes an ordinary flow. Nothing here
 * runs by itself, the result is edited on the board like any other flow.
 */
import type { StepLike } from "./conversation";
import { newTrigger, type TriggerId, type TriggerState } from "./triggers";

export interface QuickQuestion {
  text: string;
  options: string[];
}

export interface QuickForm extends TriggerState {
  welcome: { on: boolean; text: string; button: string };
  follow: { on: boolean; text: string; button: string; retry: string; retryButton: string };
  questions: QuickQuestion[];
  text: string;
  file: { url: string; name: string; kind: "image" | "video" | "document" } | null;
}

export type QuickPreset = "follow" | "link";

export const QUICK_STARTS: TriggerId[] = ["instagram_comment", "instagram_story_reply", "keyword"];
export const MAX_QUESTIONS = 5;
export const MAX_OPTIONS = 4;
export const newQuestion = (): QuickQuestion => ({ text: "", options: ["Sim", "Não"] });

export function newQuickForm(start: TriggerId, preset: QuickPreset): QuickForm {
  return {
    ...newTrigger(start),
    welcome: {
      on: preset === "link",
      text: "Oi! Que bom que você se interessou. Toque no botão que eu envio por aqui.",
      button: "Quero receber",
    },
    follow: {
      on: preset === "follow",
      text: "Antes de enviar, você precisa seguir a página. Siga e toque no botão abaixo.",
      button: "Já estou seguindo",
      retry: "Ainda não apareceu aqui que você segue a página. Siga o perfil e toque de novo.",
      retryButton: "Já segui",
    },
    questions: [],
    text: "",
    file: null,
  };
}

/** Someone has to answer before Instagram lets more than one text through. */
export const quickHasAnswer = (form: QuickForm) =>
  form.trigger_type !== "instagram_comment" ||
  form.welcome.on || form.follow.on || form.questions.length > 0;

export function buildQuickFlow(form: QuickForm): { nodes: StepLike[]; entry_node_id: string } {
  const nodes: StepLike[] = [];
  const add = (node_key: string, node_type: string, config: Record<string, unknown>) =>
    nodes.push({ node_key, node_type, config });

  const questionKeys = form.questions.map((_, i) => `pergunta_${i + 1}`);
  const delivery = form.text.trim() ? "entrega" : form.file ? "arquivo" : "entrega";
  const afterFollow = questionKeys[0] ?? delivery;
  const first = form.welcome.on
    ? "boas_vindas"
    : form.follow.on ? "pedir_para_seguir" : afterFollow;

  add("start", "start", { next_node_key: first });
  if (form.welcome.on) {
    add("boas_vindas", "send_buttons", {
      text: form.welcome.text,
      buttons: [{
        reply_id: "boas_vindas",
        title: form.welcome.button,
        next_node_key: form.follow.on ? "segue" : afterFollow,
      }],
    });
  }
  if (form.follow.on) {
    // Who already follows and tapped the first button is not asked again.
    if (form.welcome.on) {
      add("segue", "condition", {
        subject: "instagram_follows", true_next: afterFollow, false_next: "pedir_para_seguir",
      });
    }
    add("pedir_para_seguir", "send_buttons", {
      text: form.follow.text,
      buttons: [{ reply_id: "seguindo", title: form.follow.button, next_node_key: "conferir" }],
    });
    add("conferir", "condition", {
      subject: "instagram_follows", true_next: afterFollow, false_next: "pedir_de_novo",
    });
    add("pedir_de_novo", "send_buttons", {
      text: form.follow.retry,
      buttons: [{ reply_id: "ja_segui", title: form.follow.retryButton, next_node_key: "conferir" }],
    });
  }
  form.questions.forEach((question, i) => {
    const next = questionKeys[i + 1] ?? delivery;
    add(questionKeys[i], "send_buttons", {
      text: question.text,
      buttons: question.options.map((title, j) => ({
        reply_id: `p${i + 1}_${j + 1}`, title, next_node_key: next,
      })),
    });
  });
  if (delivery === "entrega") {
    add("entrega", "send_message", { text: form.text, next_node_key: form.file ? "arquivo" : "fim" });
  }
  if (form.file) {
    add("arquivo", "send_media", {
      media_type: form.file.kind,
      media_url: form.file.url,
      filename: form.file.name,
      caption: "",
      next_node_key: "fim",
    });
  }
  add("fim", "end", {});
  return { nodes, entry_node_id: "start" };
}

export type QuickSection = "trigger" | "receive" | "deliver";

/** First thing missing in each part of the form, in the order it is filled in. */
export function quickProblems(form: QuickForm): Partial<Record<QuickSection, string>> {
  const out: Partial<Record<QuickSection, string>> = {};
  const { welcome, follow } = form;
  if (welcome.on && (!welcome.text.trim() || !welcome.button.trim())) {
    out.receive = "Escreva a mensagem de boas-vindas e o texto do botão.";
  } else if (follow.on && [follow.text, follow.button, follow.retry, follow.retryButton].some((v) => !v.trim())) {
    out.receive = "Complete as mensagens que pedem para seguir.";
  } else if (form.questions.some((q) => !q.text.trim() || q.options.length === 0 || q.options.some((o) => !o.trim()))) {
    out.receive = "Escreva a pergunta e todas as respostas.";
  } else if (form.questions.some((q) => new Set(q.options.map((o) => o.trim().toLowerCase())).size < q.options.length)) {
    out.receive = "As respostas de uma pergunta precisam ser diferentes.";
  }
  if (!form.text.trim() && !form.file) {
    out.deliver = "Escreva a mensagem ou escolha o arquivo.";
  } else if (form.file && !quickHasAnswer(form)) {
    out.deliver = "O Instagram só libera arquivos depois que a pessoa responde. Ative uma mensagem com botão acima.";
  }
  return out;
}
