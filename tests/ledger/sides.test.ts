import { describe, expect, it } from "vitest";
import { headline, oneLine, postingOrder } from "../../srcs/ledger/sides";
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
`);

const tx = (title: string) => {
  const found = hueke.transactions.find((t) => t.description === title);
  if (!found) throw new Error(title);
  return found;
};
const accounts = (title: string): string[] =>
  postingOrder(hueke, tx(title).postings).map((p) => p.account);

describe("postingOrder", () => {
  it("puts where the money went first and assets and liabilities last, obligations first", () => {
    expect(accounts("Lunch")).toEqual([
      "Expenses:Food",
      "Assets:Receivable:lunch-1011",
      "Assets:Cash",
    ]);
    expect(accounts("Salary")).toEqual(["Income:Salary", "Bank:Checking"]);
  });

  it("keeps the ledger's order when every posting is on one side", () => {
    expect(accounts("Card bill")).toEqual(["Liabilities:Card", "Bank:Checking"]);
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

describe("oneLine", () => {
  it("pairs two postings in one commodity that add up to zero, the positive one first", () => {
    const pair = oneLine(postingOrder(hueke, tx("Salary").postings));
    expect([pair?.to.account, pair?.from.account]).toEqual(["Bank:Checking", "Income:Salary"]);
  });

  it("does not pair three postings or two commodities", () => {
    expect(oneLine(tx("Lunch").postings)).toBeUndefined();
    expect(oneLine(tx("Exchange").postings)).toBeUndefined();
  });
});
