import { describe, expect, it } from "vitest";
import {
  arrow,
  headline,
  isFundingAccount,
  keepsAmount,
  otherSide,
  postingOrder,
} from "../../srcs/ledger/sides";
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

2026-10-18 * "Ramen"
    Expenses:Food       1200 JPY @@ 260 NTD
    Liabilities:Card    -260 NTD

2026-10-19 * "Paid back" @NAT
    Assets:Cash                    400 NTD
    Assets:Receivable:lunch-1011  -400 NTD

2026-10-20 * "Voucher"
    Expenses:Food        100 NTD
    Income:Gift         -100 NTD

2026-10-21 * "Free transfer"
    Assets:Cash         -100 NTD
    Bank:Checking        100 NTD
    Expenses:Fee           0 NTD

2026-10-22 * "Paid abroad"
    Bank:Checking     100.00 USD @@ 3000 NTD
    Income:Salary      -3000 NTD

2026-10-23 * "Mixed"
    Expenses:Fee          10 NTD
    Income:Gift         -100 NTD
    Bank:Checking         40 NTD
    Liabilities:Card    -200 NTD
    Expenses:Food        200 NTD
    Assets:Cash           50 NTD

2026-10-24 * "Nothing"
    Expenses:Food          0 NTD
    Assets:Cash            0 NTD
`);

const tx = (title: string) => {
  const found = hueke.transactions.find((t) => t.description === title);
  if (!found) throw new Error(title);
  return found;
};
const accounts = (title: string): string[] =>
  postingOrder(hueke, tx(title).postings).map((p) => p.account);
const sides = (title: string) => {
  const found = arrow(tx(title).postings);
  return found && { from: found.from.map((p) => p.account), to: found.to.map((p) => p.account) };
};

describe("postingOrder", () => {
  it("puts the negative postings first, by sign before account type", () => {
    expect(accounts("Lunch")).toEqual([
      "Assets:Cash",
      "Assets:Receivable:lunch-1011",
      "Expenses:Food",
    ]);
    expect(accounts("Salary")).toEqual(["Income:Salary", "Bank:Checking"]);
    expect(accounts("Refund")).toEqual(["Expenses:Food", "Assets:Cash"]);
  });

  it("orders by sign in any commodities", () => {
    expect(accounts("Card bill")).toEqual(["Bank:Checking", "Liabilities:Card"]);
    expect(accounts("Exchange")).toEqual(["Bank:Checking", "Assets:Cash"]);
  });

  it("orders each side by account type, then in the ledger's order", () => {
    expect(accounts("Mixed")).toEqual([
      "Liabilities:Card",
      "Income:Gift",
      "Bank:Checking",
      "Assets:Cash",
      "Expenses:Fee",
      "Expenses:Food",
    ]);
  });

  it("puts a zero posting with the positive ones, in the ledger's order", () => {
    expect(accounts("Free gift")).toEqual(["Assets:Cash", "Expenses:Gift", "Expenses:Food"]);
  });
});

describe("headline", () => {
  const NTD = (value: string) => ({ value, commodity: "NTD" });

  it("is what the funds changed by: negative when money went out, positive when it came in", () => {
    expect(headline(hueke, tx("Lunch").postings)).toEqual({
      amounts: [NTD("-1000")],
      signed: true,
    });
    expect(headline(hueke, tx("Salary").postings)).toEqual({
      amounts: [NTD("50000")],
      signed: true,
    });
    expect(headline(hueke, tx("Refund").postings)).toEqual({ amounts: [NTD("200")], signed: true });
    expect(headline(hueke, tx("Paid back").postings)).toEqual({
      amounts: [NTD("400")],
      signed: true,
    });
  });

  it("is what was paid, not the price's commodity", () => {
    expect(headline(hueke, tx("Ramen").postings)).toEqual({ amounts: [NTD("-260")], signed: true });
  });

  it("is what left where it came from, unsigned, when every posting is a fund", () => {
    expect(headline(hueke, tx("Card bill").postings)).toEqual({
      amounts: [NTD("3000")],
      signed: false,
    });
    // Beside a posting of nothing, such as a fee of zero.
    expect(headline(hueke, tx("Free transfer").postings)).toEqual({
      amounts: [NTD("100")],
      signed: false,
    });
  });

  it("is what came in, with what was given for it, in an exchange", () => {
    expect(headline(hueke, tx("Exchange").postings)).toEqual({
      amounts: [{ value: "100", commodity: "USD" }],
      signed: false,
      given: [NTD("3000")],
    });
  });

  it("is what the negative postings hold, with their account's signs, without funds", () => {
    expect(headline(hueke, tx("Voucher").postings)).toEqual({
      amounts: [NTD("-100")],
      account: "Income:Gift",
      signed: true,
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

  it("reads several postings to several, and a zero one where the money went", () => {
    expect(sides("Swap")).toEqual({
      from: ["Assets:Cash", "Bank:Checking"],
      to: ["Expenses:Food", "Expenses:Fee"],
    });
    expect(sides("Free gift")).toEqual({
      from: ["Assets:Cash"],
      to: ["Expenses:Gift", "Expenses:Food"],
    });
  });

  it("does not read postings all on one side", () => {
    expect(sides("Nothing")).toBeUndefined();
  });
});

describe("keepsAmount", () => {
  // Whether each posting keeps its amount, where the money came from first.
  const keeps = (title: string): boolean[] => {
    const { postings } = tx(title);
    const top = headline(hueke, postings);
    const sides = arrow(postingOrder(hueke, postings));
    return [...(sides?.from ?? []), ...(sides?.to ?? [])].map((p) => keepsAmount(p, top));
  };

  it("keeps an amount in a commodity the headline does not show, on either side", () => {
    // Priced in JPY, paid in NTD: the headline is the NTD paid.
    expect(keeps("Ramen")).toEqual([false, true]);
    // Paid in USD for work priced in NTD: the headline is the USD that came in.
    expect(keeps("Paid abroad")).toEqual([true, false]);
  });

  it("leaves out both sides of an exchange, whose headline shows what was given and received", () => {
    expect(keeps("Exchange")).toEqual([false, false]);
  });
});

describe("isFundingAccount", () => {
  it("is an asset or a liability that is no receivable or payable", () => {
    const funding = (account: string): boolean => isFundingAccount(hueke, account);
    expect(funding("Assets:Cash")).toBe(true);
    expect(funding("Liabilities:Card")).toBe(true);
    expect(funding("Assets:Receivable:lunch-1011")).toBe(false);
    expect(funding("Expenses:Food")).toBe(false);
  });
});

describe("otherSide", () => {
  const other = (title: string, account: string) => {
    const { postings } = tx(title);
    const own = postings.find((p) => p.account === account);
    if (!own) throw new Error(account);
    const found = otherSide(hueke, postings, own);
    return { to: found.to, accounts: found.postings.map((p) => p.account) };
  };

  it("is where the money of a posting went to, or came from", () => {
    expect(other("Card bill", "Bank:Checking")).toEqual({
      to: true,
      accounts: ["Liabilities:Card"],
    });
    expect(other("Card bill", "Liabilities:Card")).toEqual({
      to: false,
      accounts: ["Bank:Checking"],
    });
  });

  it("has every posting across, and none of those on its own side", () => {
    expect(other("Split payment", "Expenses:Food")).toEqual({
      to: false,
      accounts: ["Assets:Cash", "Bank:Checking"],
    });
    expect(other("Split payment", "Assets:Cash")).toEqual({
      to: true,
      accounts: ["Expenses:Food"],
    });
  });

  it("is empty when all are on one side", () => {
    expect(other("Nothing", "Assets:Cash").accounts).toEqual([]);
  });
});
