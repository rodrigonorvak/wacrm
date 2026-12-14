import { describe, expect, it } from "vitest";
import { answerToText, formatPhoneBr, isValidCnpj, isValidCpf, validateAnswer } from "./answers";
import { nextFieldIndex, pipeMentions } from "./flow";
import { slugProblem, slugify } from "./slug";
import { answerFieldName, createField, type FormField } from "./types";

describe("form answers", () => {
  it("validates CPF and CNPJ check digits", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
  });

  it("requires answers only on required fields", () => {
    const required = { ...createField("short_text"), required: true };
    const optional = { ...createField("short_text"), required: false };
    expect(validateAnswer(required, undefined)).toBe("Esta pergunta é obrigatória.");
    expect(validateAnswer(optional, undefined)).toBeNull();
  });

  it("checks e-mail and phone formats", () => {
    const email = createField("email");
    const phone = createField("phone");
    expect(validateAnswer(email, "ana@empresa.com")).toBeNull();
    expect(validateAnswer(email, "ana@")).not.toBeNull();
    expect(validateAnswer(phone, "(11) 98888-7777")).toBeNull();
    expect(validateAnswer(phone, "1234")).not.toBeNull();
    expect(formatPhoneBr("11988887777")).toBe("(11) 98888-7777");
  });

  it("turns choice ids into labels", () => {
    const field = createField("choice");
    const [a, b] = field.options!;
    expect(answerToText(field, a.id)).toBe(a.label);
    expect(answerToText({ ...field, allowMultiple: true }, [a.id, b.id])).toBe(`${a.label}, ${b.label}`);
    expect(answerToText(field, "texto livre")).toBe("texto livre");
  });
});

describe("form flow", () => {
  const choice: FormField = { ...createField("choice"), id: "q1" };
  const q2: FormField = { ...createField("short_text"), id: "q2" };
  const q3: FormField = { ...createField("short_text"), id: "q3" };
  const end: FormField = { ...createField("thankyou"), id: "end" };
  const fields = [choice, q2, q3, end];

  it("goes to the next question by default", () => {
    expect(nextFieldIndex(fields, 0, {})).toBe(1);
    expect(nextFieldIndex(fields, 2, {})).toBe(3);
  });

  it("follows a logic jump for the picked option", () => {
    const withLogic = [{ ...choice, logic: [{ optionId: choice.options![0].id, goTo: "q3" }] }, q2, q3, end];
    expect(nextFieldIndex(withLogic, 0, { q1: choice.options![0].id })).toBe(2);
    expect(nextFieldIndex(withLogic, 0, { q1: choice.options![1].id })).toBe(1);
  });

  it("ends the form on an 'end' rule", () => {
    const withLogic = [{ ...choice, logic: [{ optionId: choice.options![0].id, goTo: "end" as const }] }, q2, q3, end];
    expect(nextFieldIndex(withLogic, 0, { q1: choice.options![0].id })).toBe(3);
  });

  it("skips thank-you screens in normal navigation", () => {
    const early = [q2, { ...end, id: "end1" }, q3, { ...end, id: "end2" }];
    expect(nextFieldIndex(early, 0, {})).toBe(2);
  });

  it("pipes earlier answers into titles", () => {
    const name: FormField = { ...createField("name"), id: "nm" };
    const text = pipeMentions("Prazer, @[nm]!", [name], { nm: "Ana" }, answerToText);
    expect(text).toBe("Prazer, Ana!");
  });
});

describe("form slug", () => {
  it("makes a clean address from the title", () => {
    expect(slugify("Pesquisa de Satisfação 2026!")).toBe("pesquisa-de-satisfacao-2026");
  });

  it("refuses CRM page names", () => {
    expect(slugProblem("pipelines")).not.toBeNull();
    expect(slugProblem("login")).not.toBeNull();
    expect(slugProblem("minha-pesquisa")).toBeNull();
  });
});

describe("answer field name", () => {
  it("drops mentions from the question", () => {
    const field = { ...createField("choice"), title: "Prazer, @[n1]! Qual é o seu momento?" };
    expect(answerFieldName(field)).toBe("Prazer! Qual é o seu momento?");
    expect(answerFieldName({ ...field, crmFieldName: "Momento" })).toBe("Momento");
  });
});

describe("reachedEnding", () => {
  it("replays the logic to find the ending", async () => {
    const { reachedEnding } = await import("./flow");
    const fields = [
      { id: "q", type: "choice", title: "Q", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }], logic: [{ optionId: "b", goTo: "t2" }] },
      { id: "t1", type: "thankyou", title: "ok" },
      { id: "t2", type: "thankyou", title: "no", crmStageId: "lost" },
    ] as never;
    expect(reachedEnding(fields, { q: "a" } as never)?.id).toBe("t1");
    expect(reachedEnding(fields, { q: "b" } as never)?.crmStageId).toBe("lost");
  });
});
