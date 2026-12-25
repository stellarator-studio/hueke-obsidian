import { describe, expect, it } from "vitest";
import { pendingAt } from "../../srcs/ledger/pending";
import { DECLARATIONS, ledger } from "../helpers";

const TODAY = "2026-11-10";

const waiting = (records: string, today = TODAY) =>
  pendingAt(ledger(`${DECLARATIONS}${records}`), today).map((p) => [
    p.kind === "statement" ? p.label : p.transaction.description,
    p.date,
    p.overdue,
  ]);

describe("pendingAt", () => {
  it("lists what is planned up to a week ahead, the overdue first", () => {
    const planned = (date: string, name: string): string => `
${date} ! "${name}"
    Expenses:Other   100 NTD
    Assets:Cash     -100 NTD
`;
    const records = [
      planned("2026-11-18", "Beyond"),
      planned("2026-11-17", "In a week"),
      planned("2026-11-10", "Today"),
      planned("2026-11-02", "Passed"),
    ].join("");
    expect(waiting(records)).toEqual([
      ["Passed", "2026-11-02", true],
      ["Today", "2026-11-10", false],
      ["In a week", "2026-11-17", false],
    ]);
  });

  it("leaves out what occurred or was cancelled", () => {
    expect(
      waiting(`
2026-11-09 * "Lunch"
    Expenses:Food    100 NTD
    Assets:Cash     -100 NTD
2026-11-09 # "Concert"
    Expenses:Fun     800 NTD
    Assets:Cash     -800 NTD
`),
    ).toEqual([]);
  });

  it("is overdue only once the last of its days has passed", () => {
    const trip = `
2026-11-08..2026-11-12 ! "Trip"
`;
    expect(waiting(trip)).toEqual([["Trip", "2026-11-12", false]]);
    expect(waiting(trip, "2026-11-13")).toEqual([["Trip", "2026-11-12", true]]);
  });

  const rule = (header: string, from: string, more = ""): string => `
schedule %power${header} "Power"
    from ${from}
    every 1 month${more}
    Expenses:Other   100 NTD
    Assets:Cash
`;

  it("lists the periods with nothing written, all overdue and the next within a week", () => {
    expect(waiting(rule(" !", "2026-09-15"))).toEqual([
      ["Power", "2026-09-15", true],
      ["Power", "2026-10-15", true],
      ["Power", "2026-11-15", false],
    ]);
    expect(waiting(rule(" !", "2026-11-18"))).toEqual([]);
  });

  it("lists only the next of a rule with several in the week", () => {
    const daily = rule(" !", "2026-11-11").replace("1 month", "1 day");
    expect(waiting(daily)).toEqual([["Power", "2026-11-11", false]]);
  });

  it("lists a period once when its transaction is written, and not when it is skipped", () => {
    expect(
      waiting(`${rule(" !", "2026-11-05")}
2026-11-12 ! %power/2026-11 "Paying late"
`),
    ).toEqual([["Paying late", "2026-11-12", false]]);
    expect(waiting(rule(" !", "2026-11-05", "\n    skip 2026-11"))).toEqual([]);
  });

  it("lists a period of an installment plan", () => {
    const plan = `
account Liabilities:Loan
installment %phone ! "Phone"
    principal 1200 NTD
    count 12
    method zero-rate
    from 2026-11-12
    every 1 month
    Liabilities:Loan   amount
    Assets:Cash
`;
    expect(waiting(plan)).toEqual([["Phone", "2026-11-12", false]]);
  });

  const CARD = `
account Liabilities:CreditCard %card
    primary NTD
    statement
        from 2026-01-25
        every 1 month
        due +16 days

2026-10-12 * "Supermarket"
    Expenses:Groceries        2700 NTD
    Liabilities:CreditCard   -2700 NTD
`;

  it("lists a statement to pay near its due date, with what is left", () => {
    // It closes on 2026-10-25, and is due 16 days later.
    expect(waiting(CARD, "2026-11-01")).toEqual([]);
    expect(waiting(CARD)).toEqual([["2026-10", "2026-11-10", false]]);
    expect(waiting(CARD, "2026-11-11")).toEqual([["2026-10", "2026-11-10", true]]);
    const [statement] = pendingAt(ledger(`${DECLARATIONS}${CARD}`), TODAY);
    expect(statement).toMatchObject({
      kind: "statement",
      account: { id: "Liabilities:CreditCard" },
      remaining: { value: "2700", commodity: "NTD" },
    });
  });

  it("leaves out a statement once it is paid", () => {
    expect(
      waiting(`${CARD}
2026-11-05 * "Card payment" #statement:card/2026-10
    Liabilities:CreditCard    2700 NTD
    Bank:Checking            -2700 NTD
`),
    ).toEqual([]);
  });

  it("lists only the latest of statements left unpaid, which takes in the others", () => {
    expect(waiting(CARD, "2026-12-09").map(([label]) => label)).toEqual(["2026-11"]);
  });
});
