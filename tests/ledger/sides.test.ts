import { describe, expect, it } from "vitest";
import { arrow, headline, postingOrder } from "../../srcs/ledger/sides";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Salary"
    Bank:Checking        50000 NTD
    Income:Salary       -50000 NTD

2026-10-11 * "Lunch" @NAT
    Assets:Cash                   -1000 NTD
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD

2026-10-12 * "Card bill"
    Liabilities:Card     3000 NTD
    Bank:Checking       -3000 NTD

2026-10-13 * "Exchange"
    Bank:Checking       -3000 NTD
    Assets:Cash         100.00 USD

2026-10-14 * "Refund"
    Assets:Cash          200 NTD
    Expenses:Food       -200 NTD

2026-10-15 * "Split payment"
    Assets:Cash         -300 NTD
    Bank:Checking       -700 NTD
    Expenses:Food       1000 NTD

2026-10-16 * "Swap"
    Assets:Cash         -300 NTD
    Bank:Checking       -700 NTD
    Expenses:Food        400 NTD
    Expenses:Fee         600 NTD

2026-10-17 * "Free gift"
    Expenses:Gift          0 NTD
    Assets:Cash         -100 NTD
    Expenses:Food        100 NTD
`);

const tx = (title: string) => {
  const found = hueke.transactions.find((t) => t.description === title);
  if (!found) throw new Error(title);
  return found;
};
const accounts = (title: string): string[] =>
  postingOrder(tx(title).postings).map((p) => p.account);
const sides = (title: string) => {
  const found = arrow(tx(title).postings);
  return found && { from: found.from.map((p) => p.account), to: found.to.map((p) => p.account) };
};

describe("postingOrder", () => {
  it("puts the negative postings first, by sign rather than account type", () => {
    expect(accounts("Lunch")).toEqual([
      "Assets:Cash",
      "Expenses:Food",
      "Assets:Receivable:lunch-1011",
    ]);
    expect(accounts("Salary")).toEqual(["Income:Salary", "Bank:Checking"]);
    expect(accounts("Refund")).toEqual(["Expenses:Food", "Assets:Cash"]);
  });

  it("orders by sign in any commodities", () => {
    expect(accounts("Card bill")).toEqual(["Bank:Checking", "Liabilities:Card"]);
    expect(accounts("Exchange")).toEqual(["Bank:Checking", "Assets:Cash"]);
  });

  it("puts a zero posting with the positive ones, in the ledger's order", () => {
    expect(accounts("Free gift")).toEqual(["Assets:Cash", "Expenses:Gift", "Expenses:Food"]);
  });
});

describe("headline", () => {
  it("adds up where the money went, with the signs of its first account", () => {
    expect(headline(hueke, tx("Lunch").postings)).toEqual({
      amounts: [{ value: "1000", commodity: "NTD" }],
      account: "Expenses:Food",
    });
    expect(headline(hueke, tx("Salary").postings)).toEqual({
      amounts: [{ value: "-50000", commodity: "NTD" }],
      account: "Income:Salary",
    });
  });

  it("adds up the positive amounts when every posting is on one side", () => {
    expect(headline(hueke, tx("Card bill").postings)).toEqual({
      amounts: [{ value: "3000", commodity: "NTD" }],
    });
    expect(headline(hueke, tx("Exchange").postings)).toEqual({
      amounts: [{ value: "100", commodity: "USD" }],
    });
  });
});

describe("arrow", () => {
  it("reads one posting to one, in any commodities", () => {
    expect(sides("Salary")).toEqual({ from: ["Income:Salary"], to: ["Bank:Checking"] });
    expect(sides("Exchange")).toEqual({ from: ["Bank:Checking"], to: ["Assets:Cash"] });
  });

  it("reads one posting to several, and several to one", () => {
    expect(sides("Lunch")).toEqual({
      from: ["Assets:Cash"],
      to: ["Expenses:Food", "Assets:Receivable:lunch-1011"],
    });
    expect(sides("Split payment")).toEqual({
      from: ["Assets:Cash", "Bank:Checking"],
      to: ["Expenses:Food"],
    });
  });

  it("does not read several postings to several, or a zero one", () => {
    expect(sides("Swap")).toBeUndefined();
    expect(sides("Free gift")).toBeUndefined();
  });
});
