import { describe, expect, it } from "vitest";
import { matchesCommentTrigger, matchesCommentWords } from "./comment-trigger";
import { conversationOf } from "./conversation";
import { matchOptionTitle } from "./engine";
import { buildQuickFlow, newQuestion, newQuickForm, quickProblems, type QuickForm } from "./quick";
import { validateFlowForActivation } from "./validate";

const post = { id: "1", caption: null, permalink: "", thumbnail: null };

function commentForm(change: Partial<QuickForm> = {}): QuickForm {
  const form = newQuickForm("instagram_comment", "follow");
  return {
    ...form,
    trigger_config: { ...form.trigger_config, posts: "chosen", media: [post], words: "chosen", keywords: ["prompt"] },
    text: "Aqui está",
    ...change,
  } as QuickForm;
}

const errorsOf = (form: QuickForm) => {
  const { nodes, entry_node_id } = buildQuickFlow(form);
  return validateFlowForActivation(
    { name: "Teste", channel: "instagram", trigger_type: form.trigger_type, trigger_config: form.trigger_config, entry_node_id },
    nodes,
  ).filter((issue) => issue.severity !== "warning");
};

describe("quick automation", () => {
  it("only delivers after the follow check says yes", () => {
    const { nodes } = buildQuickFlow(commentForm());
    const check = nodes.find((node) => node.node_key === "conferir")!;
    expect(check.config).toMatchObject({ subject: "instagram_follows", true_next: "entrega", false_next: "pedir_de_novo" });
    const leadsToDelivery = nodes.filter((node) => JSON.stringify(node.config).includes('"entrega"'));
    expect(leadsToDelivery).toEqual([check]);
  });

  it("builds flows that can be activated", () => {
    const file = { url: "https://x.test/a.pdf", name: "a.pdf", kind: "document" as const };
    const question = { ...newQuestion(), text: "É dono de escola?" };
    const welcome = { on: true, text: "Oi", button: "Quero" };
    for (const form of [
      commentForm(), commentForm({ file }), commentForm({ file, text: "" }),
      commentForm({ questions: [question, question], welcome, file }),
    ]) {
      expect(quickProblems(form)).toEqual({});
      expect(errorsOf(form)).toEqual([]);
    }
  });

  it("does not let a file go out before the person answers", () => {
    const form = commentForm({ file: { url: "https://x.test/a.pdf", name: "a.pdf", kind: "document" } });
    form.follow.on = false;
    expect(quickProblems(form).deliver).toBeTruthy();
    expect(errorsOf(form)).not.toEqual([]);
  });
});

describe("conversation preview", () => {
  it("shows both follow messages once and then the delivery", () => {
    const { nodes, entry_node_id } = buildQuickFlow(commentForm());
    const lines = conversationOf(nodes, entry_node_id);
    expect(lines.map((line) => line.from)).toEqual(["us", "them", "us", "them", "us"]);
    expect(lines.at(-1)).toMatchObject({ text: "Aqui está" });
  });

  it("stops on a flow that goes in circles", () => {
    expect(conversationOf([{ node_key: "a", node_type: "send_message", config: { text: "oi", next_node_key: "a" } }], "a").length)
      .toBeLessThan(100);
  });
});

describe("comment words", () => {
  const cfg = { posts: "chosen" as const, media: [post], words: "chosen" as const, keywords: ["prompt"], typos: true };
  it.each(["prompt", "PROMPT!", "quero o promp", "pompt", "promt", "prompts"])("accepts %s", (text) => {
    expect(matchesCommentWords(text, cfg)).toBe(true);
  });
  it.each(["pronto", "que legal", "", "🔥"])("ignores %s", (text) => {
    expect(matchesCommentWords(text, cfg)).toBe(false);
  });
  it("leaves alone a comment with a refused word", () => {
    const refusing = { ...cfg, exclude: ["não quero"] };
    const says = (text: string) => matchesCommentTrigger({ id: "c", text, mediaIds: [post.id] }, refusing);
    expect(says("quero o prompt")).toBe(true);
    expect(says("nao quero prompt")).toBe(false);
    expect(matchesCommentTrigger({ id: "c", text: "não quero", mediaIds: [post.id] }, { ...refusing, words: "any" })).toBe(true);
  });
  it("only on the chosen post", () => {
    expect(matchesCommentTrigger({ id: "c", text: "prompt", mediaIds: ["2"] }, cfg)).toBe(false);
  });
});

it("understands an option typed without accent or with punctuation", () => {
  const node = { node_type: "send_buttons", config: { buttons: [{ title: "Ainda não", next_node_key: "x" }, { title: "👍", next_node_key: "y" }] } };
  expect(matchOptionTitle(node, "ainda nao.")).toBe("x");
  expect(matchOptionTitle(node, "👍")).toBe("y");
  expect(matchOptionTitle(node, "❤️")).toBeNull();
  expect(matchOptionTitle(node, "talvez")).toBeNull();
});
