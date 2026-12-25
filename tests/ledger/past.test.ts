import { describe, expect, it } from "vitest";
import { pastDescriptions, pastFor } from "../../srcs/ledger/past";
import { ledger } from "../helpers";

const TEXT = `option timezone Asia/Taipei
account Assets:Receivable
    obligation receivable

2026-10-01 "Lunch"
    Expenses:Food  100 NTD
    Assets:Cash

2026-10-03 "Lunch"
    Expenses:Food  120 NTD
    Liabilities:Card

2026-10-04 "Dinner"
    Expenses:Food  300 NTD
    Assets:Cash

2026-10-05 "Dinner"
    Assets:Receivable:dinner  300 NTD
    Assets:Cash

2026-10-06 # "Trip"
    Expenses:Travel  900 NTD
    Assets:Cash

schedule %rent "Rent"
    from 2026-10-01
    every 1 month
    count 1
    Expenses:Rent  500 NTD
    Assets:Cash
`;

describe("pastDescriptions", () => {
  it("has each description once, those used most first, its transactions latest first", () => {
    const found = [...pastDescriptions(ledger(TEXT))].map(([text, past]) => [
      text,
      past.map((tx) => tx.effective.localDate),
    ]);
    // Not the dinner lent, a debt of its own, the trip cancelled, or the period of a schedule.
    expect(found).toEqual([
      ["Lunch", ["2026-10-03", "2026-10-01"]],
      ["Dinner", ["2026-10-04"]],
    ]);
  });
});

describe("pastFor", () => {
  const hueke = ledger(TEXT);
  const start = (description: string, accounts: readonly string[]) => {
    const past = pastDescriptions(hueke).get(description);
    if (!past) throw new Error(`no ${description}`);
    const { transaction, postings } = pastFor(hueke, past, accounts);
    return [transaction.effective.localDate, postings?.map((p) => p.account)];
  };

  it("starts from the latest, or the latest with the account chosen", () => {
    expect(start("Lunch", [])).toEqual(["2026-10-03", ["Expenses:Food", "Liabilities:Card"]]);
    expect(start("Lunch", ["Assets:Cash"])).toEqual([
      "2026-10-01",
      ["Expenses:Food", "Assets:Cash"],
    ]);
  });

  it("pays from another account chosen, and leaves the postings out for one of another kind", () => {
    expect(start("Dinner", ["Assets:Bank"])).toEqual([
      "2026-10-04",
      ["Expenses:Food", "Assets:Bank"],
    ]);
    expect(start("Dinner", ["Expenses:Gifts"])).toEqual(["2026-10-04", undefined]);
  });
});
