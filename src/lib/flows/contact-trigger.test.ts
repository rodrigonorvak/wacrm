import { describe, expect, it } from "vitest";

import { dateReady, matchesEvent, meetsCondition, type ContactSnapshot } from "./contact-trigger";
import { newFlowTrigger, parseTriggers } from "./triggers";
import type { ContactCondition } from "./types";
import { validateFlowForActivation } from "./validate";

const contact: ContactSnapshot = {
  fields: { name: "João Silva", phone: "5511", email: null, company: "" },
  tags: new Set(["t1"]),
  values: new Map([["f1", "Enfermagem"]]),
};
const is = (subject: ContactCondition["subject"], key: string, operator: ContactCondition["operator"], value?: string) =>
  meetsCondition({ subject, key, operator, value }, contact);

describe("conditions of a contact event", () => {
  it("compares without minding accents and capitals", () => {
    expect(is("system_field", "name", "contains", "JOAO")).toBe(true);
    expect(is("custom_field", "f1", "equals", " enfermagem ")).toBe(true);
    expect(is("custom_field", "f1", "not_equals", "Direito")).toBe(true);
    expect(is("custom_field", "f2", "equals", "Enfermagem")).toBe(false);
  });
  it("knows what is empty", () => {
    expect(is("system_field", "email", "absent")).toBe(true);
    expect(is("system_field", "company", "present")).toBe(false);
    expect(is("tag", "t1", "present")).toBe(true);
    expect(is("tag", "t2", "absent")).toBe(true);
  });
  it("an unfinished one never passes", () => {
    expect(is("system_field", "name", "contains", "")).toBe(false);
    expect(is("tag", "", "absent")).toBe(false);
  });
});

describe("matchesEvent", () => {
  const event = { kind: "tag_added" as const, ref: "t1", trigger_id: "" };
  it("only the chosen tag, or any", () => {
    const trigger = (config: Record<string, unknown>) => ({ id: "a", type: "tag_added" as const, config });
    expect(matchesEvent(trigger({ tags: "chosen", tag_ids: ["t1"] }), event)).toBe(true);
    expect(matchesEvent(trigger({ tags: "chosen", tag_ids: ["t2"] }), event)).toBe(false);
    expect(matchesEvent(trigger({ tags: "any", tag_ids: [] }), event)).toBe(true);
    expect(matchesEvent({ ...trigger({ tags: "any" }), type: "tag_removed" }, event)).toBe(false);
  });
});

describe("contact triggers in a flow", () => {
  const errors = (type: Parameters<typeof newFlowTrigger>[0], config: Record<string, unknown> = {}) => {
    const trigger = newFlowTrigger(type);
    return validateFlowForActivation(
      { name: "x", trigger_type: type, trigger_config: {}, triggers: [{ ...trigger, config: { ...trigger.config, ...config } }], entry_node_id: null }, [],
    ).filter((issue) => issue.scope === "trigger").length;
  };
  it("are accepted on both channels, within limits", () => {
    for (const channel of ["whatsapp", "instagram"] as const) {
      expect(parseTriggers([newFlowTrigger("contact_created")], channel)).toHaveLength(1);
    }
    expect(parseTriggers([{ id: "a", type: "tag_added", config: { conditions: "x" } }], "whatsapp")).toBeNull();
    expect(parseTriggers([{ id: "a", type: "tag_added", config: { conditions: Array(11).fill({}) } }], "whatsapp")).toBeNull();
  });
  it("say what is missing", () => {
    expect(errors("contact_created")).toBe(0);
    expect(errors("contact_created", { conditions: [{ subject: "tag", key: "", operator: "present" }] })).toBe(1);
    expect(errors("custom_field_changed")).toBe(1);
    expect(errors("system_field_changed", { field: "email" })).toBe(0);
    expect(errors("tag_added")).toBe(1);
    expect(errors("tag_added", { tags: "any" })).toBe(0);
    expect(errors("contact_date")).toBe(1);
    expect(errors("contact_date", { field_id: "f" })).toBe(0);
  });
  it("refuses a date it could not run", () => {
    const date = { source: "created_at", when: "after", days: 1, time: "09:00" } as const;
    expect(dateReady(date)).toBe(true);
    expect(dateReady({ ...date, time: "25:00" })).toBe(false);
    expect(dateReady({ ...date, days: 366 })).toBe(false);
  });
});
