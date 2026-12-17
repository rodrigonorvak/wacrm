import { describe, expect, it } from "vitest";
import { parseTime } from "./date-field";

describe("parseTime", () => {
  it("reads a typed time", () => {
    expect(parseTime("930")).toBe("09:30");
    expect(parseTime("16:24")).toBe("16:24");
  });
  it("ignores what is not a time", () => {
    for (const text of ["", "9", "2460", "1275", "12345"]) expect(parseTime(text)).toBeNull();
  });
});
