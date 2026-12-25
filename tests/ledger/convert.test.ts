import { describe, expect, it } from "vitest";
import {
  asList,
  asWritten,
  convertedTo,
  leftOut,
  measured,
  measureKey,
  measureOf,
} from "../../srcs/ledger/convert";
import { periodOf, periodsBetween } from "../../srcs/ledger/buckets";
import { categoryShares, incomeExpense, primaryShares } from "../../srcs/ledger/dashboard";
import { sheetShares } from "../../srcs/ledger/sheet";
import { heldCommodities, netWorthIn, worthByCommodity } from "../../srcs/ledger/trend";
import { DECLARATIONS, ledger } from "../helpers";

/** A trip to Tokyo paid in yen, with the yen bought in NTD, and some USD held. */
const TRIP = ledger(`${DECLARATIONS}
commodity JPY
    precision 0

2026-09-30 * "Salary"
    Bank:Checking   50000 NTD
    Income:Salary  -50000 NTD

2026-10-01 * "Buy yen"
    Assets:Yen      10000 JPY @@ 2100 NTD
    Bank:Checking   -2100 NTD

2026-10-05 * "Ramen"
    Expenses:Food    1500 JPY
    Assets:Yen      -1500 JPY

2026-10-06 * "Lunch"
    Expenses:Food     200 NTD
    Bank:Checking    -200 NTD

2026-10-07 * "Gift"
    Bank:USD          100 USD
    Income:Gift      -100 USD

2026-10-31 price JPY 0.2 NTD
`);

const NTD = convertedTo("NTD", []);
const OCTOBER = "2026-10-31";

describe("measures", () => {
  it("count one commodity as it is, or convert every one at a day's price", () => {
    expect(
      measured(TRIP, asWritten("NTD"), [{ value: "1500", commodity: "JPY" }], OCTOBER).value,
    ).toBe("0");
    expect(measured(TRIP, NTD, [{ value: "1500", commodity: "JPY" }], OCTOBER).value).toBe("300");
    expect(measured(TRIP, NTD, [{ value: "1500", commodity: "JPY" }], "2026-10-02").value).toBe(
      "315",
    );
    expect(measured(TRIP, NTD, [{ value: "200", commodity: "NTD" }], OCTOBER).value).toBe("200");
  });
  it("add up what converts and name what does not", () => {
    const amounts = [
      { value: "200", commodity: "NTD" },
      { value: "1500", commodity: "JPY" },
      { value: "100", commodity: "USD" },
    ];
    expect(measured(TRIP, NTD, amounts, OCTOBER)).toEqual({ value: "500", commodity: "NTD" });
    expect(leftOut(TRIP, NTD, amounts, OCTOBER)).toEqual(["USD"]);
    expect(asList(TRIP, NTD, amounts, OCTOBER)).toEqual([{ value: "500", commodity: "NTD" }]);
    expect(asList(TRIP, asWritten("NTD"), amounts, OCTOBER)).toEqual(amounts);
  });
  it("use the fallback prices where the ledger has none", () => {
    const usd = convertedTo("NTD", [{ commodity: "USD", quote: "NTD", unitPrice: "32" }]);
    expect(measured(TRIP, usd, [{ value: "100", commodity: "USD" }], OCTOBER).value).toBe("3200");
  });
  it("read back from their key", () => {
    const usd = convertedTo("NTD", [{ commodity: "USD", quote: "NTD", unitPrice: "32" }]);
    expect(measureOf(measureKey(usd))).toEqual(usd);
    expect(measureOf(measureKey(asWritten("JPY")))).toEqual(asWritten("JPY"));
  });
});

describe("the overview converted", () => {
  it("adds up income and expense in every commodity at the period's last day", () => {
    const [october] = incomeExpense(
      TRIP,
      "month",
      [periodOf(TRIP, "month", "2026-10-15")],
      [],
      NTD,
    );
    // The ramen at the price of 2026-10-31, 0.2; the gift in USD has no price and is left out.
    expect(october?.expense).toEqual([{ value: "500", commodity: "NTD" }]);
    expect(october?.income).toEqual([{ value: "0", commodity: "NTD" }]);
  });
  it("converts the categories of the donuts", () => {
    expect(
      categoryShares(TRIP, "month", "2026-10", "expense", NTD, OCTOBER).map((s) => [
        s.account,
        s.amount.value,
      ]),
    ).toEqual([["Expenses:Food", "500"]]);
    expect(
      primaryShares(TRIP, "month", "2026-10", "expense", NTD, OCTOBER).map((s) => s.amount.value),
    ).toEqual(["500"]);
    expect(categoryShares(TRIP, "month", "2026-10", "income", NTD, OCTOBER)).toEqual([]);
  });
  it("converts the balance sheet at the period's end", () => {
    const shares = sheetShares(TRIP, "month", "2026-10-15", "asset", NTD).map((s) => [
      s.account,
      s.balance.value,
      s.change.value,
    ]);
    // Yen 8500 at 0.2; the bank's 47700 NTD; USD has no price, so its account counts nothing
    // and is left out as one without a balance or a change.
    expect(shares).toEqual([
      ["Assets:Yen", "1700", "1700"],
      ["Bank:Checking", "47700", "-2300"],
    ]);
  });
  it("converts the net worth at each period's end", () => {
    const periods = [periodOf(TRIP, "month", "2026-09-15"), periodOf(TRIP, "month", "2026-10-15")];
    expect(netWorthIn(TRIP, "month", periods, NTD, "accounting")).toEqual(["50000", "49400"]);
    expect(netWorthIn(TRIP, "month", periods, asWritten("JPY"), "accounting")).toEqual([
      "0",
      "8500",
    ]);
  });
});

describe("worthByCommodity", () => {
  const months = periodsBetween(TRIP, "month", "2026-09-01", "2026-10-31");

  it("gives each commodity held, in the measure at the period's end, the largest first", () => {
    const rows = worthByCommodity(TRIP, "month", months, 1, NTD);
    // The yen at the price of 2026-10-31, 0.2; the USD has no price and comes last, unvalued;
    // nothing held before is worth nothing.
    expect(rows).toEqual([
      {
        commodity: "NTD",
        held: { value: "47700", commodity: "NTD" },
        value: { value: "47700", commodity: "NTD" },
        before: { value: "50000", commodity: "NTD" },
        quantity: { value: "-2300", commodity: "NTD" },
      },
      {
        commodity: "JPY",
        held: { value: "8500", commodity: "JPY" },
        value: { value: "1700", commodity: "NTD" },
        before: { value: "0", commodity: "NTD" },
        quantity: { value: "1700", commodity: "NTD" },
      },
      {
        commodity: "USD",
        held: { value: "100", commodity: "USD" },
        before: { value: "0", commodity: "NTD" },
      },
    ]);
  });

  it("splits a change into what is held and the price", () => {
    const moved = ledger(`${DECLARATIONS}
commodity JPY
    precision 0

2026-10-01 * "Buy yen"
    Assets:Yen      10000 JPY @@ 2000 NTD
    Bank:Checking   -2000 NTD

2026-10-31 price JPY 0.2 NTD

2026-11-10 * "Buy more yen"
    Assets:Yen      1000 JPY @@ 250 NTD
    Bank:Checking   -250 NTD

2026-11-30 price JPY 0.25 NTD
`);
    const periods = periodsBetween(moved, "month", "2026-10-01", "2026-11-30");
    const yen = worthByCommodity(moved, "month", periods, 1, NTD).find(
      (r) => r.commodity === "JPY",
    );
    // From 2000 to 2750: 1000 more yen at 0.25 is 250, the rest, 500, is the price.
    expect(yen).toMatchObject({
      value: { value: "2750" },
      before: { value: "2000" },
      quantity: { value: "250" },
    });
  });

  it("leaves out what is held at neither period's end, and has no change for the first period", () => {
    const rows = worthByCommodity(TRIP, "month", months, 0, NTD);
    expect(rows).toEqual([
      {
        commodity: "NTD",
        held: { value: "50000", commodity: "NTD" },
        value: { value: "50000", commodity: "NTD" },
      },
    ]);
  });
});

describe("heldCommodities", () => {
  it("lists the commodities with a balance or a change in the period", () => {
    expect(heldCommodities(TRIP, "month", "2026-09")).toEqual(["NTD"]);
    expect(heldCommodities(TRIP, "month", "2026-10")).toEqual(["JPY", "NTD", "USD"]);
  });
});
