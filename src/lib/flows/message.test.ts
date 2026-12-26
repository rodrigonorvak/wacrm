import { describe, expect, it } from "vitest";
import { conversationOf } from "./conversation";
import { applyEdgeConnection, outgoingSlots, unlinkNodeReferences } from "./edges";
import { messageOf, newBlock, upgradeToMessage, waitsForChoice, withFreshIds, type MessageBlock, type MessageButton, type QuestionBlock } from "./message";
import type { FlowChannel } from "./types";
import { validateFlowForActivation } from "./validate";

const button = (id: string, title: string, rest: Partial<MessageButton> = {}): MessageButton => ({ id, title, action: "step", next_node_key: "fim", ...rest });
const site = (id: string) => button(id, `Site ${id}`, { action: "url", next_node_key: "", url: "https://malybo.com.br" });
const text = (buttons: MessageButton[] = [], id = "t"): MessageBlock => ({ id, kind: "text", text: "Oi", buttons });
const question = (rest: Partial<QuestionBlock> = {}): QuestionBlock => ({ ...(newBlock("question") as QuestionBlock), id: "q", text: "Qual?", ...rest });
const config = (blocks: MessageBlock[], rest = {}) => ({ blocks, quick_replies: [], next_node_key: "fim", ...rest });
const node = (cfg: Record<string, unknown>) => ({ node_key: "m", node_type: "message", config: cfg });

const errors = (cfg: Record<string, unknown>, channel: FlowChannel = "instagram", trigger_type = "keyword", trigger_config: Record<string, unknown> = { keywords: ["oi"] }) =>
  validateFlowForActivation(
    { name: "Teste", channel, trigger_type, trigger_config, entry_node_id: "start" } as never,
    [{ node_key: "start", node_type: "start", config: { next_node_key: "m" } }, node(cfg), { node_key: "fim", node_type: "end", config: {} }] as never,
  ).filter((issue) => issue.severity === "error").map((issue) => issue.message);

describe("message step", () => {
  it("has one exit per choice, one per deadline, and one at the end when nothing waits", () => {
    const slots = (cfg: Record<string, unknown>) => outgoingSlots(node(cfg) as never).map(({ id }) => id);
    expect(slots(config([text([button("a", "A"), site("s")]), question()]))).toEqual(["button:a", "none:q", "next"]);
    expect(slots(config([question(), text([button("a", "A")])]))).toEqual(["button:a", "none:q"]);
    expect(waitsForChoice(messageOf(config([text([site("s")])])))).toBe(false);
  });

  it("connects and disconnects each exit", () => {
    const cfg = config([text([button("a", "A")]), question()]);
    const patch = applyEdgeConnection(node(cfg) as never, "none:q", "outro")!;
    expect((patch.blocks as QuestionBlock[])[1].no_answer_next).toBe("outro");
    expect(applyEdgeConnection(node(cfg) as never, "button:zzz", "outro")).toBeNull();
    const [clean] = unlinkNodeReferences([node(cfg)] as never, "fim");
    expect(JSON.stringify(clean.config)).not.toContain('"fim"');
  });

  it("gives a copy its own ids", () => {
    const cfg = config([text([button("a", "A")]), question({ options: [{ id: "o", title: "Sim" }] })]);
    const copy = JSON.stringify(withFreshIds(cfg));
    for (const id of ['"a"', '"q"', '"o"', '"t"']) expect(copy).not.toContain(`"id":${id}`);
  });

  it("accepts a full message", () => {
    expect(errors(config([
      text(), { id: "d", kind: "delay", seconds: 3 }, { id: "i", kind: "image", url: "https://x.test/a.png", filename: "a.png" },
      { id: "g", kind: "gallery", cards: [1, 2].map((i) => ({ id: `c${i}`, title: "Curso", subtitle: "", image: "https://x.test/a.png", buttons: [button(`b${i}`, "Quero")] })) },
      question({ answer: "email", save_to: { type: "system", key: "email" }, no_answer_next: "fim" }),
    ]))).toEqual([]);
  });

  it("refuses what each channel refuses", () => {
    expect(errors(config([text([site("a"), button("b", "B")])]))).toEqual([]);
    expect(errors(config([text([site("a"), button("b", "B")])]), "whatsapp").join()).toContain("sozinho");
    expect(errors(config([text()], { quick_replies: [button("r", "R")] }), "whatsapp").join()).toContain("só existem no Instagram");
    expect(errors(config([text([button("a", "A"), button("b", "a")])])).join()).toContain("iguais");
    expect(errors(config([text([button("a", "A", { next_node_key: "" })])])).join()).toContain("Escolha o que acontece");
    expect(errors(config([text([{ ...site("a"), url: "javascript:alert(1)" }])])).join()).toContain("endereço completo");
    expect(errors(config([{ id: "d", kind: "delay", seconds: 3 }])).join()).toContain("além do atraso");
    expect(errors(config([]))).toHaveLength(1);
  });

  it("only lets one message go out before who commented answers", () => {
    const comment = { posts: "any", media: [], words: "any", keywords: [], public_replies: [], also_dm: false };
    const run = (cfg: Record<string, unknown>) => errors(cfg, "instagram", "instagram_comment", comment);
    expect(run(config([text([button("a", "A")])]))).toEqual([]);
    expect(run(config([text(), text([button("a", "A")], "t2")])).length).toBeGreaterThan(0);
  });

  it("turns the older steps into a message", () => {
    const old = { text: "Oi", buttons: [{ reply_id: "a", title: "A", next_node_key: "fim" }] };
    expect(upgradeToMessage("send_buttons", old, "instagram")).toMatchObject({ quick_replies: [{ id: "a", title: "A" }] });
    expect(upgradeToMessage("send_buttons", old, "whatsapp")!.blocks[0]).toMatchObject({ buttons: [{ id: "a", action: "step" }] });
    expect(upgradeToMessage("send_buttons", { ...old, footer_text: "x" }, "whatsapp")).toBeNull();
  });

  it("shows every content in the preview and follows the first choice", () => {
    const nodes = [node(config([text(), question({ answer: "choice", options: [{ id: "o", title: "Sim" }] }), text([], "t2")], { quick_replies: [button("r", "Quero", { next_node_key: "x" })] })),
      { node_key: "x", node_type: "send_message", config: { text: "Aqui", next_node_key: "" } }];
    expect(conversationOf(nodes as never, "m").map((line) => ("text" in line ? line.text : line.from))).toEqual(["Oi", "Qual?", "Sim", "Oi", "Quero", "Aqui"]);
  });
});
