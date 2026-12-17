import { describe, expect, it } from "vitest";
import {
  bankDifference,
  isReconciled,
  isZero,
  leftToReconcile,
  standings,
} from "../../srcs/ledger/reconciliation";
import { viewsAt } from "../../srcs/ledger/statements";
import { DECLARATIONS, ledger } from "../helpers";

const CARD = `
account Liabilities:CreditCard %card
    primary NTD
    statement
        from 2026-01-25
        every 1 month
        due +16 days
`;

const of = (records: string, at: string) => standings(ledger(`${DECLARATIONS}${records}`), at);

describe("isReconciled", () => {
  it("is an asset or a liability, without receivables", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Bank:Checking                 -1000 NTD
`);
    expect(isReconciled(hueke, "Bank:Checking")).toBe(true);
    expect(isReconciled(hueke, "Assets:Receivable")).toBe(false);
    expect(isReconciled(hueke, "Assets:Receivable:lunch-1011")).toBe(false);
    expect(isReconciled(hueke, "Expenses:Food")).toBe(false);
  });
});

describe("standings", () => {
  const CASH = `
2026-10-01 * "Salary"
    Assets:Cash        1000 NTD
    Income:Salary     -1000 NTD

2026-10-11 "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash        -300 NTD
`;

  it("says an account with no Balance, mark or billing cycle was never reconciled", () => {
    const records = `
2026-10-11 "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash        -300 NTD
`;
    expect(of(records, "2026-10-31")).toEqual([
      { account: "Assets:Cash", state: "never", failed: false, uncleared: 1 },
    ]);
  });

  it("counts the postings left to mark, up to the date", () => {
    expect(of(CASH, "2026-10-31")).toEqual([
      { account: "Assets:Cash", state: "todo", failed: false, uncleared: 1 },
    ]);
    expect(of(CASH, "2026-10-05")).toEqual([
      { account: "Assets:Cash", state: "done", failed: false, uncleared: 0 },
    ]);
  });

  it("leaves out an account with nothing by the date", () => {
    expect(of(CASH, "2026-09-30")).toEqual([]);
  });

  it("gives the last Balance that holds, and says when one does not", () => {
    const held = `${CASH}\n2026-10-05 balance Assets:Cash 1000 NTD\n`;
    expect(of(held, "2026-10-05")).toEqual([
      { account: "Assets:Cash", state: "done", failed: false, uncleared: 0, held: "2026-10-05" },
    ]);
    const failed = `${held}\n2026-10-20 balance Assets:Cash 900 NTD\n`;
    expect(of(failed, "2026-10-31")).toMatchObject([
      { state: "todo", failed: true, held: "2026-10-05" },
    ]);
  });

  it("does not ask for what a pad generated, nor for what is planned", () => {
    const records = `
2026-10-01 * "Salary"
    Assets:Cash        1000 NTD
    Income:Salary     -1000 NTD

2026-10-05 balance Assets:Cash 900 NTD pad -> Expenses:ReconcileDiff

2026-10-11 ! "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash        -300 NTD
`;
    expect(of(records, "2026-10-31")).toEqual([
      { account: "Assets:Cash", state: "done", failed: false, uncleared: 0, held: "2026-10-05" },
    ]);
  });

  it("asks for a closed statement until a Balance checks it", () => {
    const records = `${CARD}
2026-10-12 * "Supermarket"
    Expenses:Groceries        2700 NTD
    Liabilities:CreditCard   -2700 NTD
`;
    expect(of(records, "2026-10-31")).toMatchObject([
      { account: "Liabilities:CreditCard", state: "todo", uncleared: 0, statement: "2026-10" },
    ]);
    const [checked] = of(
      `${records}\n2026-10-25 balance Liabilities:CreditCard -2700 NTD\n`,
      "2026-10-31",
    );
    expect(checked).toMatchObject({ state: "done", held: "2026-10-25" });
    expect(checked?.statement).toBeUndefined();
  });

  it("puts a Balance that does not hold first, and what is done last", () => {
    const records = `
2026-10-01 * "Opening"
    Assets:Cash         1000 NTD
    Bank:Done           1000 NTD
    Bank:Wrong          1000 NTD
    Income:Salary      -3000 NTD

2026-10-02 "Taxi"
    Expenses:Transport   300 NTD
    Assets:Cash         -300 NTD

2026-10-05 balance Bank:Wrong 900 NTD
`;
    expect(of(records, "2026-10-31").map((s) => s.account)).toEqual([
      "Bank:Wrong",
      "Assets:Cash",
      "Bank:Done",
    ]);
  });
});

describe("leftToReconcile", () => {
  it("counts the accounts with something to do as of the last day of the period", () => {
    const hueke = ledger(`${DECLARATIONS}
2020-10-01 * "Salary"
    Assets:Cash        1000 NTD
    Income:Salary     -1000 NTD

2020-11-11 "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash        -300 NTD
`);
    expect(leftToReconcile(hueke, "2020-10-31")).toEqual({ at: "2020-10-31", count: 0 });
    expect(leftToReconcile(hueke, "2020-11-30")).toEqual({ at: "2020-11-30", count: 1 });
  });
});

describe("bankDifference", () => {
  it("is the books minus the bank", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Salary"
    Assets:Cash        1000 NTD
    Income:Salary     -1000 NTD
`);
    const [view] = viewsAt(hueke, "Assets:Cash\n2026-10-31");
    if (!view) throw new Error("no view");
    const less = bankDifference(view, { value: "900", commodity: "NTD" });
    expect(less).toEqual({ value: "100", commodity: "NTD" });
    expect(isZero(less)).toBe(false);
    expect(isZero(bankDifference(view, { value: "1000", commodity: "NTD" }))).toBe(true);
  });
});
