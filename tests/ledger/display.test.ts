import { describe, expect, it } from "vitest";
import { presenter } from "../../srcs/ledger/display";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(DECLARATIONS);
const salary = { value: "-50000", commodity: "NTD" };
const lunch = { value: "1234.5", commodity: "USD" };

describe("presenter", () => {
  it("writes every amount to at most two places past the precision, padded to the precision", () => {
    const p = presenter(hueke, { flipIncomeExpense: true, negative: "minus", hideAmounts: false });
    expect(p.amount({ value: "1000/3", commodity: "NTD" })).toBe("333.33 NTD");
    expect(p.amount({ value: "1234.5", commodity: "USD" })).toBe("1,234.50 USD");
    expect(p.value({ value: "10.123456", commodity: "USD" })).toBe("10.1235");
    expect(p.amount({ value: "120", commodity: "NTD" })).toBe("120 NTD");
  });

  it("takes the sign of the rounded value, and keeps the exact one for what is computed", () => {
    const p = presenter(hueke, { flipIncomeExpense: true, negative: "minus", hideAmounts: false });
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
    const p = presenter(hueke, { flipIncomeExpense: true, negative: "minus", hideAmounts: false });
    expect(p.amount(salary, "Income:Salary")).toBe("50,000 NTD");
    expect(p.amount(lunch, "Expenses:Food")).toBe("-1,234.50 USD");
    expect(p.amount(salary, "Assets:Cash")).toBe("-50,000 NTD");
    expect(p.amount(salary)).toBe("-50,000 NTD");
    expect(p.negative(lunch, "Expenses:Food")).toBe(true);
  });

  it("keeps the ledger's signs when flipping is off", () => {
    const p = presenter(hueke, { flipIncomeExpense: false, negative: "minus", hideAmounts: false });
    expect(p.amount(salary, "Income:Salary")).toBe("-50,000 NTD");
  });

  it("writes negative figures in parentheses when asked", () => {
    const p = presenter(hueke, {
      flipIncomeExpense: true,
      negative: "parentheses",
      hideAmounts: false,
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
    });
    expect(p.amount(salary, "Income:Salary")).toBe("**** NTD");
    expect(p.value(lunch, "Expenses:Food")).toBe("****");
    expect(p.negative(lunch, "Expenses:Food")).toBe(false);
    expect(p.shown(salary, "Income:Salary")).toEqual({ value: "50000", commodity: "NTD" });
    expect(p.hidden).toBe(true);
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
    });
    expect(brackets.amount({ value: "-2.5", commodity: "GOLD" })).toBe("(Gold 2.50)");
    expect(brackets.amount({ value: "-120", commodity: "NTD" })).toBe("(120) NTD");
    const hidden = presenter(formats, {
      flipIncomeExpense: true,
      negative: "minus",
      hideAmounts: true,
    });
    expect(hidden.amount({ value: "-2.5", commodity: "GOLD" })).toBe("Gold ****");
  });
});
