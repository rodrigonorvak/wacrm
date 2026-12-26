import { describe, expect, it } from "vitest";
import { fillText, matchOption, readAnswer, showFields } from "./answers";

describe("answers of a question", () => {
  it.each([
    ["email", "é Maria@Escola.com.br, ok?", "maria@escola.com.br"], ["email", "não tenho", null],
    ["phone", "(83) 98888-7777", "5583988887777"], ["phone", "+351 912 345 678", "351912345678"], ["phone", "123", null],
    ["number", "R$ 1.500,50", "1500,50"], ["number", "uns 3", null],
    ["first_name", "Me chamo Ana", "Ana"], ["first_name", "123", null],
    ["url", "veja malybo.com.br/curso", "https://malybo.com.br/curso"], ["url", "javascript:alert(1)", null],
    ["date", "5/8/2027", "05/08/2027"], ["date", "31/02/2027", null],
    ["datetime", "25/08/2027 às 14h30", "25/08/2027 14:30"], ["datetime", "25/08/2027", null],
  ] as const)("%s: %s", (kind, text, expected) => expect(readAnswer(kind, text)).toBe(expected));

  it("matches a typed option without accents, but a tap only by id", () => {
    const options = [{ id: "a", title: "Educação" }, { id: "b", title: "Outro" }];
    expect(matchOption(options, { text: "educacao" })?.id).toBe("a");
    expect(matchOption(options, { id: "antigo", text: "Outro" })).toBeUndefined();
  });
});

describe("data of the contact in a text", () => {
  const data = { name: "Maria da Silva", email: "", phone: "", company: "", fields: new Map([["curso", "Direito"]]) };
  it("fills what exists and never shows a code", () => {
    expect(fillText("Oi {{primeiro_nome}}! {{campo: Curso}} {{vars.dia}}{{nada}}{{email}}", { dia: "sexta" }, data)).toBe("Oi Maria! Direito sexta");
  });
  it("reads as a name on the screen", () => expect(showFields("Oi {{primeiro_nome}}, {{campo: Curso}}")).toBe("Oi [Primeiro nome], [Curso]"));
});
