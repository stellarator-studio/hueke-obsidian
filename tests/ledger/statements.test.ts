import { describe, expect, it } from "vitest";
import { reconcile } from "@hueke/hueke";
import {
  billingAccounts,
  hasBillingCycle,
  shownStatement,
  statementMarks,
  statementOf,
  statementsOf,
  statementStart,
  viewsAt,
} from "../../srcs/ledger/statements";
import { labelName, periodName } from "../../srcs/ui/views/chart";
import { DECLARATIONS, ledger } from "../helpers";

const CARD = `${DECLARATIONS}
account Liabilities:CreditCard %card
    primary NTD
    statement
        from 2026-01-25
        every 1 month
        due +16 days

2026-10-03 "Bookstore"
    Expenses:Other            500 NTD
    Liabilities:CreditCard   -500 NTD

2026-10-12 * "Supermarket"
    Expenses:Groceries        2700 NTD
    Liabilities:CreditCard   -2700 NTD

2026-10-25 %card/2026-10 "October statement"

2026-10-25 balance Liabilities:CreditCard -3200 NTD

2026-11-05 * "Card payment" #statement:card/2026-10
    Liabilities:CreditCard    2000 NTD
    Bank:Checking            -2000 NTD

2026-11-20 "Dinner"
    Expenses:Food             800 NTD
    Liabilities:CreditCard   -800 NTD
`;

describe("billing cycles", () => {
  it("are the accounts with a statement and an anchor", () => {
    const h = ledger(CARD);
    expect(billingAccounts(h).map((b) => [b.account.id, b.anchor])).toEqual([
      ["Liabilities:CreditCard", "card"],
    ]);
    expect(hasBillingCycle(h, "Liabilities:CreditCard")).toBe(true);
    expect(hasBillingCycle(h, "Assets:Cash")).toBe(false);
  });

  it("name a statement by a period anchor, with a label or a number", () => {
    const h = ledger(CARD);
    expect(statementOf(h, "card/2026-10")).toEqual({
      account: "Liabilities:CreditCard",
      statement: "2026-10",
    });
    expect(statementOf(h, "card/n10")?.statement).toBe("n10");
    expect(statementOf(h, "other/2026-10")).toBeUndefined();
    expect(statementOf(h, "card")).toBeUndefined();
    expect(statementOf(h, "card/")).toBeUndefined();
  });

  it("list Core's views as statements, one per period with its commodities", () => {
    const h = ledger(CARD);
    // Core has a view of a period once the account has something by its end.
    const statements = statementsOf(viewsAt(h, "Liabilities:CreditCard\n2026-11-12"));
    expect(statements.map((s) => s.period.label)).toEqual(["2026-10", "2026-11"]);
    const october = statements[0];
    expect(october?.views.map((v) => v.commodity)).toEqual(["NTD"]);
    expect(october?.period.realization).toBe("fulfilled");
    expect(october?.views[0]?.progress?.remaining.value).toBe("1200");
    expect(october?.views[0]?.overdue).toBe(true);
  });

  it("show the one chosen, else the last that has closed, else the last", () => {
    const h = ledger(CARD);
    const statements = statementsOf(viewsAt(h, "Liabilities:CreditCard\n2026-11-12"));
    expect(shownStatement(statements, "")?.period.label).toBe("2026-10");
    expect(shownStatement(statements, "2026-11")?.period.label).toBe("2026-11");
    expect(shownStatement(statements, "n11")?.period.label).toBe("2026-11");
    // A statement not in the list falls back to the default.
    expect(shownStatement(statements, "2027-05")?.period.label).toBe("2026-10");
    // Before anything has closed, the last one.
    const early = statementsOf(viewsAt(h, "Liabilities:CreditCard\n2026-10-20"));
    expect(shownStatement(early, "")?.period.label).toBe("2026-10");
    expect(shownStatement([], "")).toBeUndefined();
  });

  it("start the day after the previous closing, and are none before the first period", () => {
    const h = ledger(CARD);
    const views = reconcile(h, { account: "Liabilities:CreditCard", at: "2026-11-12" });
    const october = views.find((v) => v.period?.label === "2026-10");
    const first = reconcile(h, { account: "Liabilities:CreditCard", at: "2026-01-20" });
    expect(october && statementStart(october)).toBe("2026-09-26");
    expect(first).toEqual([]);
  });

  it("mark closing and due dates on the calendar, overdue as of today", () => {
    const h = ledger(CARD);
    const marks = statementMarks(h, "2026-10-26", "2026-12-06", "2026-11-12");
    const at = (date: string): string[] =>
      (marks.get(date) ?? []).map((m) => `${m.kind} ${m.label}${m.overdue ? " overdue" : ""}`);
    expect(at("2026-11-10")).toEqual(["due 2026-10 overdue"]);
    expect(at("2026-11-25")).toEqual(["closes 2026-11"]);
    expect(marks.get("2026-11-25")?.[0]?.date).toBe("2026-11-25");
    expect(at("2026-10-25")).toEqual([]);
    const later = statementMarks(h, "2026-11-30", "2027-01-10", "2026-11-12");
    expect(later.get("2026-12-11")?.map((m) => `${m.kind} ${m.label}`)).toEqual(["due 2026-11"]);
    expect(later.get("2026-12-25")?.map((m) => `${m.kind} ${m.label}`)).toEqual(["closes 2026-12"]);
  });

  it("give each mark its statement's closing date, a due date to come included", () => {
    const h = ledger(CARD);
    // On 2026-11-12, December's statement has not started; it is due in January.
    const marks = statementMarks(h, "2027-01-01", "2027-01-31", "2026-11-12");
    const due = marks.get("2027-01-10")?.find((m) => m.kind === "due");
    expect(due).toMatchObject({ label: "2026-12", closes: "2026-12-25" });
    // As of that date Core lists it; as of today it does not.
    const listed = (at: string) =>
      reconcile(h, { account: "Liabilities:CreditCard", at }).map((v) => v.period?.label);
    expect(listed("2026-12-25")).toContain("2026-12");
    expect(listed("2026-11-12")).not.toContain("2026-12");
    const closing = statementMarks(h, "2026-11-01", "2026-11-30", "2026-11-12").get("2026-11-25");
    expect(closing?.map((m) => [m.kind, m.closes])).toEqual([["closes", "2026-11-25"]]);
  });

  it("draw nothing far ahead of today or before the dates Core reads", () => {
    const h = ledger(CARD);
    expect(statementMarks(h, "0001-01-01", "0001-02-04", "2026-11-12").size).toBe(0);
    expect(statementMarks(h, "2029-01-01", "2029-02-04", "2026-11-12").size).toBe(0);
  });

  it("put a day's closing before its due date", () => {
    const h = ledger(`${DECLARATIONS}
account Liabilities:CardA %a
    statement
        from 2026-01-10
        every 1 month
account Liabilities:CardB %b
    statement
        from 2026-01-25
        every 1 month
        due +16 days

2026-01-05 "Lunch"
    Expenses:Food             100 NTD
    Liabilities:CardB        -100 NTD
`);
    const marks = statementMarks(h, "2026-02-01", "2026-02-28", "2026-02-01");
    expect(marks.get("2026-02-10")?.map((m) => `${m.kind} ${m.account.id}`)).toEqual([
      "closes Liabilities:CardA",
      "due Liabilities:CardB",
    ]);
  });
});

describe("a period's name from its label", () => {
  it("follows the label's length, and writes a day as it is", () => {
    expect(labelName("2026")).toBe(periodName("year", "2026"));
    expect(labelName("2026-Q3")).toBe(periodName("quarter", "2026-Q3"));
    expect(labelName("2026-10")).toBe(periodName("month", "2026-10"));
    expect(labelName("2026-W46")).toBe(periodName("week", "2026-W46"));
    expect(labelName("2026-11-05")).toBe("2026-11-05");
  });
});
