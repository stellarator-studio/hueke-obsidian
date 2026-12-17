import { describe, expect, it } from "vitest";
import { pendingAt } from "../../srcs/ledger/pending";
import { DECLARATIONS, ledger } from "../helpers";

const TODAY = "2026-11-10";

const waiting = (records: string, today = TODAY) =>
  pendingAt(ledger(`${DECLARATIONS}${records}`), today).map((p) => [
    p.kind === "planned" ? p.transaction.description : p.label,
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
