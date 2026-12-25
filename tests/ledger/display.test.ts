import { describe, expect, it } from "vitest";
import { DEFAULT_DISPLAY, presenter } from "../../srcs/ledger/display";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(DECLARATIONS);
const salary = { value: "-50000", commodity: "NTD" };
const lunch = { value: "1234.5", commodity: "USD" };

describe("presenter", () => {
  it("writes every amount to at most two places past the precision, padded to the precision", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(p.amount({ value: "1000/3", commodity: "NTD" })).toBe("333.33 NTD");
    expect(p.amount({ value: "1234.5", commodity: "USD" })).toBe("1,234.50 USD");
    expect(p.value({ value: "10.123456", commodity: "USD" })).toBe("10.1235");
    expect(p.amount({ value: "120", commodity: "NTD" })).toBe("120 NTD");
  });

  it("takes the sign of the rounded value, and keeps the exact one for what is computed", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    const tiny = { value: "-0.00001", commodity: "USD" };
    expect(p.negative(tiny)).toBe(false);
    expect(p.value(tiny)).toBe("0.00");
    expect(p.shown(tiny)).toEqual(tiny);
    expect(p.rounded(tiny)).toEqual({ value: "0", commodity: "USD" });
    expect(p.rounded({ value: "-1000/3", commodity: "NTD" })).toEqual({
      value: "-333.33",
      commodity: "NTD",
    });
  });

  it("flips income and expense by default, nothing else", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(p.amount(salary, "Income:Salary")).toBe("50,000 NTD");
    expect(p.amount(lunch, "Expenses:Food")).toBe("-1,234.50 USD");
    expect(p.amount(salary, "Assets:Cash")).toBe("-50,000 NTD");
    expect(p.amount(salary)).toBe("-50,000 NTD");
    expect(p.negative(lunch, "Expenses:Food")).toBe(true);
  });

  it("keeps the ledger's signs when flipping is off", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: false,
      negative: "minus",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(p.amount(salary, "Income:Salary")).toBe("-50,000 NTD");
  });

  it("writes negative figures in parentheses when asked", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "parentheses",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(p.amount(lunch, "Expenses:Food")).toBe("(1,234.50) USD");
    expect(p.value(salary, "Assets:Cash")).toBe("(50,000)");
    expect(p.value({ value: "0", commodity: "NTD" }, "Expenses:Food")).toBe("0");
  });

  it("writes every value as asterisks when amounts are hidden, with no sign", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "parentheses",
      hideAmounts: true,
      fractions: false,
      bigNumbers: "full",
    });
    expect(p.amount(salary, "Income:Salary")).toBe("**** NTD");
    expect(p.value(lunch, "Expenses:Food")).toBe("****");
    expect(p.negative(lunch, "Expenses:Food")).toBe(false);
    expect(p.shown(salary, "Income:Salary")).toEqual({ value: "50000", commodity: "NTD" });
    expect(p.hidden).toBe(true);
  });
});

describe("exact amounts", () => {
  const p = presenter(hueke, {
    flipIncomeExpense: true,
    negative: "minus",
    hideAmounts: false,
    fractions: false,
    bigNumbers: "full",
  });

  it("writes a rounded amount exactly, a fraction above one with its mixed number", () => {
    expect(p.exact({ value: "10000/3", commodity: "NTD" })).toBe("10,000/3 NTD = 3,333 1/3 NTD");
    expect(p.exact({ value: "-1/6", commodity: "NTD" })).toBe("-1/6 NTD");
    expect(p.exact({ value: "10.123456", commodity: "USD" })).toBe("10.123456 USD");
  });

  it("has nothing for an amount shown exactly", () => {
    expect(p.exact({ value: "1234.5", commodity: "USD" })).toBeUndefined();
    expect(p.exact({ value: "1/4", commodity: "NTD" })).toBeUndefined();
  });

  it("splits the exact value into its whole part and fraction, signed by the options", () => {
    expect(p.fractionParts({ value: "10000/3", commodity: "NTD" })).toEqual({
      before: "",
      whole: "3,333",
      fraction: ["1", "3"],
      after: "",
    });
    expect(p.fractionParts({ value: "-1/6", commodity: "NTD" })).toEqual({
      before: "-",
      whole: "",
      fraction: ["1", "6"],
      after: "",
    });
    expect(p.fractionParts({ value: "0.125", commodity: "NTD" })).toEqual({
      before: "",
      whole: "",
      fraction: ["1", "8"],
      after: "",
    });
    expect(p.fractionParts({ value: "10.123456", commodity: "USD" })).toBeUndefined();
    const parens = presenter(hueke, { ...DEFAULT_DISPLAY, negative: "parentheses" });
    expect(parens.fractionParts({ value: "-1000/3", commodity: "NTD" })).toEqual({
      before: "(",
      whole: "333",
      fraction: ["1", "3"],
      after: ")",
    });
    expect(p.isRounded({ value: "1000/3", commodity: "NTD" })).toBe(true);
    expect(p.isRounded({ value: "1/4", commodity: "NTD" })).toBe(false);
  });

  it("writes rounded amounts exactly when fractions are asked for", () => {
    const f = presenter(hueke, { ...DEFAULT_DISPLAY, fractions: true });
    expect(f.amount({ value: "10000/3", commodity: "NTD" })).toBe("3,333 1/3 NTD");
    expect(f.amount({ value: "1000/3", commodity: "NTD" }, "Expenses:Food")).toBe("-333 1/3 NTD");
    expect(f.value({ value: "-1/6", commodity: "NTD" })).toBe("-1/6");
    expect(f.value({ value: "-0.125", commodity: "NTD" })).toBe("-1/8");
    expect(f.amount({ value: "1234.5", commodity: "USD" })).toBe("1,234.50 USD");
    expect(f.exact({ value: "1000/3", commodity: "NTD" })).toBeUndefined();
  });

  it("stays rounded, with its exact value on hover, when the denominator is too large", () => {
    const f = presenter(hueke, { ...DEFAULT_DISPLAY, fractions: true });
    expect(f.value({ value: "10.123456", commodity: "USD" })).toBe("10.1235");
    expect(f.exact({ value: "10.123456", commodity: "USD" })).toBe("10.123456 USD");
    expect(f.amount({ value: "1000/101", commodity: "NTD" })).toBe("9.9 NTD");
  });

  it("flips and signs as the shown amount, and has nothing with amounts hidden", () => {
    expect(p.exact({ value: "1000/3", commodity: "NTD" }, "Expenses:Food")).toBe(
      "-1,000/3 NTD = -333 1/3 NTD",
    );
    const parens = presenter(hueke, {
      flipIncomeExpense: false,
      negative: "parentheses",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(parens.exact({ value: "-1000/3", commodity: "NTD" })).toBe(
      "(1,000/3) NTD = (333 1/3) NTD",
    );
    const hidden = presenter(hueke, { ...DEFAULT_DISPLAY, hideAmounts: true, fractions: false });
    expect(hidden.exact({ value: "1000/3", commodity: "NTD" })).toBeUndefined();
  });
});

describe("presenter with commodity formats", () => {
  const formats = ledger(`${DECLARATIONS}
commodity TWSE
    precision 0
    format {amount} shares ({leaf})
commodity GOLD
    display-name Gold
    precision 2
    format {name} {amount}

2026-10-12 * "Opening"
    Assets:Broker      1000 TWSE:0050
    Equity:Opening    -1000 TWSE:0050
`);

  it("writes an amount with its commodity through the commodity's format", () => {
    const p = presenter(formats, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    // Inherited from TWSE; `{leaf}` is the shown commodity's.
    expect(p.amount({ value: "1000", commodity: "TWSE:0050" })).toBe("1,000 shares (0050)");
    expect(p.amount({ value: "-2.5", commodity: "GOLD" })).toBe("-Gold 2.50");
    expect(p.amount({ value: "120", commodity: "NTD" })).toBe("120 NTD");
    // The value alone has no format.
    expect(p.value({ value: "-2.5", commodity: "GOLD" })).toBe("-2.50");
  });

  it("puts the sign before the format's whole text, parentheses around it, or hides the value", () => {
    const brackets = presenter(formats, {
      flipIncomeExpense: true,
      negative: "parentheses",
      hideAmounts: false,
      fractions: false,
      bigNumbers: "full",
    });
    expect(brackets.amount({ value: "-2.5", commodity: "GOLD" })).toBe("(Gold 2.50)");
    expect(brackets.amount({ value: "-120", commodity: "NTD" })).toBe("(120) NTD");
    const hidden = presenter(formats, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: true,
      fractions: false,
      bigNumbers: "full",
    });
    expect(hidden.amount({ value: "-2.5", commodity: "GOLD" })).toBe("Gold ****");
  });
});

describe("compact", () => {
  const of = (bigNumbers: "full" | "western" | "eastern", extra = {}) =>
    presenter(hueke, { ...DEFAULT_DISPLAY, bigNumbers, ...extra });
  it("writes a figure of seven digits or more in millions, billions and trillions", () => {
    const p = of("western");
    expect(p.compact({ value: "12345678", commodity: "NTD" })).toBe("12.35M NTD");
    expect(p.compact({ value: "123456789", commodity: "NTD" })).toBe("123.5M NTD");
    expect(p.compact({ value: "2500000000", commodity: "NTD" })).toBe("2.5B NTD");
    expect(p.compact({ value: "-3000000000000", commodity: "NTD" })).toBe("-3T NTD");
  });
  it("writes it in 萬, 億 and 兆", () => {
    const p = of("eastern");
    expect(p.compact({ value: "12345678", commodity: "NTD" })).toBe("1,234.6萬 NTD");
    expect(p.compact({ value: "250000000", commodity: "NTD" })).toBe("2.5億 NTD");
  });
  it("takes the next unit for a figure that rounds up to it", () => {
    const short = (bigNumbers: "western" | "eastern", value: string): string =>
      of(bigNumbers).compact({ value, commodity: "NTD" });
    expect(short("western", "999999999")).toBe("1B NTD");
    expect(short("western", "-999999999999")).toBe("-1T NTD");
    expect(short("western", "999949999")).toBe("999.9M NTD");
    expect(short("western", "99999999")).toBe("100M NTD");
    expect(short("eastern", "99999999")).toBe("1億 NTD");
    expect(short("eastern", "99995000")).toBe("9,999.5萬 NTD");
    expect(short("eastern", "999999999999")).toBe("1兆 NTD");
  });
  it("leaves smaller figures, in full, and hidden amounts as they are", () => {
    expect(of("western").compact({ value: "999999", commodity: "NTD" })).toBe("999,999 NTD");
    expect(of("full").compact({ value: "12345678", commodity: "NTD" })).toBe("12,345,678 NTD");
    expect(
      of("western", { hideAmounts: true }).compact({ value: "12345678", commodity: "NTD" }),
    ).toBe("**** NTD");
  });
  it("writes the sign as the options say, after flipping", () => {
    const p = of("western", { negative: "parentheses" });
    expect(p.compact({ value: "-12345678", commodity: "NTD" })).toBe("(12.35M) NTD");
    expect(of("western").compact({ value: "-12345678", commodity: "NTD" }, "Income:Salary")).toBe(
      "12.35M NTD",
    );
  });
});

describe("asWritten", () => {
  it("writes the exact value with its commodity, not rounded", () => {
    const p = presenter(hueke, DEFAULT_DISPLAY);
    expect(p.asWritten({ value: "0.2135", commodity: "NTD" })).toBe("0.2135 NTD");
    expect(p.amount({ value: "0.2135", commodity: "NTD" })).toBe("0.21 NTD");
    expect(p.asWritten({ value: "1234.5", commodity: "USD" })).toBe("1,234.50 USD");
  });
  it("hides it as every amount", () => {
    const p = presenter(hueke, { ...DEFAULT_DISPLAY, hideAmounts: true });
    expect(p.asWritten({ value: "0.2135", commodity: "NTD" })).toBe("**** NTD");
  });
});
