import { describe, expect, it } from "vitest";
import { Hueke, check, parse } from "@hueke/hueke";
import { OPTION_NAMES, numberExample, optionStates } from "../../srcs/ledger/options";
import { ledger } from "../helpers";

/** The settings of a ledger with Core's diagnostics, by name. */
function states(hueke: Hueke) {
  return new Map(optionStates(hueke, check(hueke)).map((s) => [s.name, s]));
}

/** The diagnostic codes attached to each setting, leaving out settings with none. */
function codes(hueke: Hueke): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of optionStates(hueke, check(hueke)))
    if (s.diagnostics.length > 0) out[s.name] = s.diagnostics.map((d) => d.code);
  return out;
}

describe("optionStates", () => {
  it("lists every setting in the order of the settings table", () => {
    const hueke = ledger("option group-mark .\noption timezone Asia/Taipei\n");
    expect(optionStates(hueke, check(hueke)).map((s) => s.name)).toEqual([...OPTION_NAMES]);
  });

  it("gives the value written and where, and none for a setting not written", () => {
    const text = "option timezone Asia/Taipei\noption strict account entity\n";
    const s = states(ledger(text));
    expect(s.get("timezone")?.written).toBe("Asia/Taipei");
    expect(s.get("strict")?.written).toBe("account entity");
    expect(s.get("timezone")?.spans.map((x) => text.slice(x.start, x.end))).toEqual([
      "option timezone Asia/Taipei",
    ]);
    expect(s.get("week-start")).not.toHaveProperty("written");
    expect(s.get("week-start")?.spans).toEqual([]);
  });

  it("gives the first writing's value and every writing of a setting written twice", () => {
    const text =
      "option timezone Asia/Taipei\noption week-start sunday\noption week-start friday\n";
    const ws = states(ledger(text)).get("week-start");
    expect(ws?.written).toBe("sunday");
    expect(ws?.spans.map((x) => text.slice(x.start, x.end))).toEqual([
      "option week-start sunday",
      "option week-start friday",
    ]);
  });

  it("does not count a setting written only in an included module", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse("main.hueke", "option timezone Asia/Taipei\ninclude settings.hueke\n"),
    );
    hueke.load("settings.hueke", parse("settings.hueke", "option week-start sunday\n"));
    hueke.init("main.hueke");
    const ws = states(hueke).get("week-start");
    expect(ws).not.toHaveProperty("written");
    expect(ws?.spans).toEqual([]);
  });

  it("attaches a setting's diagnostics to it and to no other", () => {
    const hueke = ledger(`option timezone Asia/Taipei
option week-start sunday
option week-start friday
option pad-account Equity:Pad
option strict nothing
account-root Flow asset
option income-expense on Flow
option decimal-mark ,
option group-mark ,

2026-10-11 * "Unbalanced"
    Expenses:Food     300 NTD
    Assets:Cash      -200 NTD
`);
    expect(codes(hueke)).toEqual({
      "week-start": ["option.duplicate"],
      strict: ["option.invalid-value"],
      "income-expense": ["option.invalid-root"],
      "decimal-mark": ["option.invalid-number-format"],
    });
  });

  it("attaches a missing time zone to the time zone", () => {
    const hueke = ledger("option week-start sunday\n");
    expect(codes(hueke)).toEqual({ timezone: ["option.missing-timezone"] });
  });

  it("does not attach a diagnostic of another module", () => {
    const hueke = ledger("option timezone Asia/Taipei\noption timezone UTC\n");
    const elsewhere = check(hueke).map((d) => ({ ...d, source: "other.hueke" }));
    expect(optionStates(hueke, elsewhere).flatMap((s) => s.diagnostics)).toEqual([]);
  });
});

describe("numberExample", () => {
  it("writes a number with the marks given", () => {
    expect(numberExample(".", ",")).toBe("1,234.56");
    expect(numberExample(",", ".")).toBe("1.234,56");
    expect(numberExample(".", null)).toBe("1234.56");
    expect(numberExample(".", "'")).toBe("1'234.56");
  });
});
