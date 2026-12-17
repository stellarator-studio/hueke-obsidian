import { describe, expect, it } from "vitest";
import { monthsOf, monthViews } from "../../srcs/ledger/months";
import { postingIndex, transactionIndex } from "../../srcs/ledger/memo";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-08-31 * "Salary"
    Assets:Cash        1000 NTD
    Income:Salary     -1000 NTD

2026-10-01 "Taxi"
    Expenses:Transport  300 NTD
    Assets:Cash        -300 NTD

2026-10-15 balance Assets:Cash 700 NTD

2026-10-20 "Lunch"
    Expenses:Food       100 NTD
    Assets:Cash:Purse  -100 NTD

2026-10-31T23:30 * "Dinner"
    Expenses:Food       200 NTD
    Assets:Cash        -200 NTD

2026-11-05 "Exchange"
    Assets:Cash        -300 NTD
    Assets:Cash          10 USD @@ 300 NTD
`);

const CASH = "Assets:Cash";

/** The views of a month up to a date: what each says, its postings by their description. */
const views = (at: string) =>
  monthViews(hueke, `${CASH}\n${at}`).map((v) => ({
    commodity: v.commodity,
    after: v.range.after?.localDate,
    until: v.range.until.localDate,
    opening: v.opening.value,
    postings: v.postings.map((id) => {
      const p = postingIndex(hueke).get(id);
      return p && transactionIndex(hueke).get(p.transaction)?.description;
    }),
    closing: v.closing.value,
  }));

describe("monthsOf", () => {
  it("has the months with something in the account, with what is left to mark", () => {
    expect(monthsOf(hueke, CASH, "2026-10-31")).toEqual([
      { month: "2026-08", uncleared: 0 },
      { month: "2026-10", uncleared: 2 },
      { month: "2026-11", uncleared: 2 },
    ]);
  });

  it("has the month shown too, in its place, with nothing in it", () => {
    expect(monthsOf(hueke, CASH, "2026-09-30").map((m) => m.month)).toEqual([
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
  });

  it("has none for an account with nothing", () => {
    expect(monthsOf(hueke, "Bank:Empty", "2026-10-31")).toEqual([]);
  });
});

describe("monthViews", () => {
  it("covers the whole month, whatever Balances it has, from the closing of the one before", () => {
    expect(views("2026-10-31")).toEqual([
      {
        commodity: "NTD",
        after: "2026-09-30",
        until: "2026-10-31",
        opening: "1000",
        postings: ["Taxi", "Lunch", "Dinner"],
        closing: "400",
      },
    ]);
  });

  it("stops at the date, with what a Balance asserts there", () => {
    expect(views("2026-10-15")).toMatchObject([{ postings: ["Taxi"], closing: "700" }]);
    expect(monthViews(hueke, `${CASH}\n2026-10-15`)[0]?.asserted?.value).toBe("700");
  });

  it("starts from nothing in the first month, and in a commodity new to the account", () => {
    expect(views("2026-08-31")).toMatchObject([
      { after: undefined, opening: "0", postings: ["Salary"], closing: "1000" },
    ]);
    expect(views("2026-11-30")).toMatchObject([
      { commodity: "NTD", opening: "400", closing: "100" },
      { commodity: "USD", opening: "0", postings: ["Exchange"], closing: "10" },
    ]);
  });

  it("has the balance of a month without postings, and nothing before the first", () => {
    expect(views("2026-09-30")).toMatchObject([{ opening: "1000", postings: [], closing: "1000" }]);
    expect(views("2026-07-31")).toEqual([]);
  });
});
