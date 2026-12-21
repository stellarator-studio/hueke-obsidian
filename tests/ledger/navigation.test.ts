import { describe, expect, it } from "vitest";
import { accountText, breadcrumb, obligationOf, shownAccount } from "../../srcs/ledger/navigation";
import { byDate, timeOf } from "../../srcs/ledger/timeline";
import { postingRows } from "../../srcs/ledger/rows";
import { query } from "@hueke/hueke";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-12T08:30 * "Breakfast"
    Expenses:Food:Breakfast     80 NTD
    Assets:Cash                -80 NTD

2026-10-12T12:10 * "Lunch"
    Expenses:Food:Lunch        150 NTD
    Assets:Cash               -150 NTD

2026-10-13 * "Bus"
    Expenses:Transport          15 NTD
    Assets:Cash                -15 NTD
`);

/** Accounts with display names at some of their levels. */
const NAMED = ledger(`${DECLARATIONS}
account Assets:Bank
    display-name Cathay Bank

account Assets:Bank:Savings
    display-name Rainy days

2026-10-01 * "Opening"
    Assets:Bank:Savings    100 NTD
    Assets:Bank:Checking    50 NTD
    Equity:Opening
`);

describe("breadcrumb", () => {
  it("names each level with the account up to it", () => {
    expect(breadcrumb(hueke, "Expenses:Food:Lunch")).toEqual([
      { name: "Expenses", account: "Expenses" },
      { name: "Food", account: "Expenses:Food" },
      { name: "Lunch", account: "Expenses:Food:Lunch" },
    ]);
    expect(breadcrumb(hueke, "")).toEqual([]);
  });

  it("names a level by its display name when it has one", () => {
    expect(breadcrumb(NAMED, "Assets:Bank:Savings").map((c) => [c.name, c.account])).toEqual([
      ["Assets", "Assets"],
      ["Cathay Bank", "Assets:Bank"],
      ["Rainy days", "Assets:Bank:Savings"],
    ]);
    expect(breadcrumb(NAMED, "Assets:Bank:Checking").at(-1)?.name).toBe("Checking");
  });
});

describe("timeline", () => {
  it("groups postings by date, keeping their order, and reads the time of day", () => {
    const rows = postingRows(hueke, query(hueke).accounts("Assets:Cash").postings(), "effective");
    const days = byDate(rows);
    expect(days.map((d) => [d.date, d.items.map((r) => timeOf(r.date) ?? "")])).toEqual([
      ["2026-10-12", ["08:30", "12:10"]],
      ["2026-10-13", [""]],
    ]);
  });
});

describe("shownAccount", () => {
  it("shows an obligation as its obligation account, and other accounts as they are", () => {
    const owed = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD
`);
    expect(shownAccount(owed, "Assets:Receivable:lunch-1011")).toBe("Assets:Receivable");
    expect(shownAccount(owed, "Assets:Receivable")).toBe("Assets:Receivable");
    expect(shownAccount(owed, "Assets:Cash")).toBe("Assets:Cash");
  });
});

describe("obligationOf", () => {
  const lent = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch for Nat"
    Assets:Receivable:lunch-1011  150 NTD @NAT
    Assets:Cash
`);

  it("finds the obligation an account is on, and none elsewhere", () => {
    expect(obligationOf(lent, "Assets:Receivable:lunch-1011")).toBe("Assets:Receivable:lunch-1011");
    expect(obligationOf(lent, "Assets:Receivable")).toBeUndefined();
    expect(obligationOf(lent, "Assets:Cash")).toBeUndefined();
  });

  it("writes an obligation without its own name", () => {
    expect(accountText(lent, "Assets:Receivable:lunch-1011", "History")).toBe(
      "Assets:Receivable:History",
    );
    expect(accountText(lent, "Assets:Receivable", "History")).toBe("Assets:Receivable");
    expect(accountText(lent, "Assets:Cash", "History")).toBe("Assets:Cash");
  });
});
