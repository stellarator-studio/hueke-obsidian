import { afterEach, describe, expect, it } from "vitest";
import { chooseLanguage } from "../../srcs/i18n";
import { labelName, periodName } from "../../srcs/ui/views/names";

afterEach(() => {
  chooseLanguage("en");
});

describe("periodName", () => {
  it("names a period from Core's label in the interface language", () => {
    chooseLanguage("hak");
    expect(periodName("year", "2026")).toBe("2026 年");
    expect(periodName("quarter", "2026-Q3")).toBe("2026 年第 3 季");
    expect(periodName("month", "2026-01")).toBe("2026 年 1 月");
    expect(periodName("week", "2027-W01")).toBe("2027 年第 1 禮拜");
    chooseLanguage("en");
    expect(periodName("quarter", "2026-Q3")).toBe("Q3 2026");
    expect(periodName("week", "2026-W46")).toBe("Week 46, 2026");
  });
});

describe("labelName", () => {
  it("names a cycle's period by its month, with its place there from the second on", () => {
    chooseLanguage("hak");
    expect(labelName("2026-03")).toBe("2026 年 3 月");
    expect(labelName("2026-03/2")).toBe("2026 年 3 月第 2 期");
    expect(labelName("2026-03/12")).toBe("2026 年 3 月第 12 期");
    chooseLanguage("en");
    expect(labelName("2026-03")).toBe("2026-3");
    expect(labelName("2026-03/2")).toBe("2026-3 no. 2");
  });
});
