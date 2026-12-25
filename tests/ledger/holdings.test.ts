import { describe, expect, it } from "vitest";
import type { PriceEntry } from "@hueke/hueke";
import { holdingQuotes, holdingTotals, positions, type Position } from "../../srcs/ledger/holdings";
import { DECLARATIONS, ledger } from "../helpers";

const AT = "2026-10-31";

/** Dollars bought with NTD, ten AAPL bought with some of them, and gold of unknown cost. */
const BOUGHT = `${DECLARATIONS}
2026-10-01 * "Exchange"
    Bank:USD        3000 USD @ 30 NTD
    Bank:Checking  -90000 NTD

2026-10-02 * "Buy"
    Assets:Broker   10 AAPL @ 150 USD
    Bank:USD       -1500 USD

2026-10-03 * "A gift"
    Assets:Safe     2 GOLD
    Equity:Opening -2 GOLD
`;
const PRICED = ledger(`${BOUGHT}
2026-10-20 price USD 32 NTD
2026-10-20 price AAPL 160 USD
`);

const at = (
  text: Parameters<typeof positions>[0],
  trials: Readonly<Record<string, string>> = {},
  fallback: readonly PriceEntry[] = [],
  quote = "NTD",
): Position[] => positions(text, quote, AT, fallback, new Map(Object.entries(trials)));

/** Each commodity's unit price and where it is from. */
const priced = (rows: readonly Position[]): Record<string, string> =>
  Object.fromEntries(
    rows.map((r) => [r.commodity, r.price ? `${r.price.unitPrice} ${r.price.basis}` : "none"]),
  );

describe("positions", () => {
  it("gives the quantity, cost, value and gain of each commodity, the largest value first", () => {
    expect(at(PRICED).map(({ price, ...r }) => ({ ...r, unitPrice: price?.unitPrice }))).toEqual([
      // 160 USD at 32 NTD; bought at 150 USD at 30 NTD.
      {
        commodity: "AAPL",
        quantity: "10",
        cost: "45000",
        unitPrice: "5120",
        value: "51200",
        unrealized: "6200",
      },
      {
        commodity: "USD",
        quantity: "1500",
        cost: "45000",
        unitPrice: "32",
        value: "48000",
        unrealized: "3000",
      },
      { commodity: "GOLD", quantity: "2", unitPrice: undefined },
    ]);
  });

  it("leaves out what is unknown instead of giving zero", () => {
    const gold = at(PRICED).find((r) => r.commodity === "GOLD");
    expect(Object.keys(gold ?? {}).sort()).toEqual(["commodity", "quantity"]);
  });

  it("counts what happened by the end of the day, not what is planned or later", () => {
    const h = ledger(`${BOUGHT}
2026-10-31 * "More"
    Assets:Safe     1 GOLD
    Equity:Opening -1 GOLD

2026-10-31 ! "Planned"
    Assets:Safe     5 GOLD
    Equity:Opening -5 GOLD

2026-11-01 * "Later"
    Assets:Safe     7 GOLD
    Equity:Opening -7 GOLD
`);
    expect(at(h).find((r) => r.commodity === "GOLD")?.quantity).toBe("3");
  });

  it("lists nothing in a ledger with only the commodity they are valued in", () => {
    const h = ledger(`${DECLARATIONS}
2026-10-01 * "Pay"
    Assets:Cash      100 NTD
    Income:Salary   -100 NTD
`);
    expect(at(h)).toEqual([]);
  });

  it("values at a fallback price or a reference rate, without converting a cost at it", () => {
    const h = ledger(`${DECLARATIONS}
2026-10-01 * "Left over"
    Assets:Cash     100 USD
    Equity:Opening -100 USD

2026-10-02 * "Buy"
    Assets:Broker   1 AAPL @ 50 USD
    Assets:Cash    -50 USD
`);
    const fallback = [{ commodity: "USD", quote: "NTD", unitPrice: "33" }];
    expect(priced(at(h, {}, fallback))).toEqual({ AAPL: "1650 fallback", USD: "33 fallback" });
    // The reference rate of the plugin's own.
    expect(priced(at(h))).toEqual({ AAPL: "1500 fallback", USD: "30 fallback" });
    expect(at(h, {}, fallback).every((r) => r.cost === undefined)).toBe(true);
  });
});

describe("prices tried out", () => {
  it("replace the ledger's price of one commodity, and change its value and gain only", () => {
    const rows = at(PRICED, { AAPL: "6000" });
    expect(priced(rows)).toEqual({ AAPL: "6000 override", USD: "32 ledger", GOLD: "none" });
    expect(rows[0]).toMatchObject({ value: "60000", cost: "45000", unrealized: "15000" });
  });

  it("change what is converted through the commodity", () => {
    expect(priced(at(PRICED, { USD: "40" }))).toEqual({
      AAPL: "6400 override",
      USD: "40 override",
      GOLD: "none",
    });
  });

  it("can be several at once, each commodity's own before one it is converted through", () => {
    expect(priced(at(PRICED, { USD: "40", AAPL: "6000", GOLD: "2500" }))).toEqual({
      AAPL: "6000 override",
      USD: "40 override",
      GOLD: "2500 override",
    });
  });

  it("of a stock say nothing about the currency it is priced in", () => {
    // The ledger has no price of the dollar, so a way through the stock would be the only one of it.
    const h = ledger(`${DECLARATIONS}
2026-10-01 * "Opening"
    Bank:USD        3000 USD
    Equity:Opening -3000 USD

2026-10-02 * "Buy"
    Assets:Broker   10 AAPL @ 150 USD
    Bank:USD       -1500 USD
`);
    expect(priced(at(h, { AAPL: "9000" }))).toEqual({ AAPL: "9000 override", USD: "30 fallback" });
  });

  it("are left aside for a commodity no longer held", () => {
    const h = ledger(`${BOUGHT}
2026-10-20 price USD 32 NTD

2026-10-21 * "Exchange back"
    Bank:USD       -1500 USD @ 32 NTD
    Bank:Checking   48000 NTD
`);
    expect(priced(at(h, { USD: "40" }))).toEqual({ AAPL: "4800 ledger", GOLD: "none" });
  });
});

describe("holdingTotals", () => {
  it("adds up what is known: values, and gains with the costs they are of", () => {
    expect(holdingTotals(at(PRICED))).toEqual({
      value: "99200",
      gain: { unrealized: "9200", cost: "90000" },
    });
  });

  it("counts a value without a cost in the market value only", () => {
    expect(holdingTotals(at(PRICED, { GOLD: "1000" }))).toEqual({
      value: "101200",
      gain: { unrealized: "9200", cost: "90000" },
    });
  });

  it("gives nothing, not zero, when nothing is known", () => {
    expect(holdingTotals(at(PRICED).filter((r) => r.commodity === "GOLD"))).toEqual({});
  });
});

describe("holdingQuotes", () => {
  it("gives the report commodity, then those the ledger prices others in, not what is priced", () => {
    expect(holdingQuotes(PRICED, "NTD")).toEqual(["NTD", "USD"]);
    expect(holdingQuotes(PRICED, "USD")).toEqual(["USD", "NTD"]);
  });

  it("takes them from a price record alone, and not from what is planned", () => {
    const h = ledger(`${DECLARATIONS}
2026-10-01 ! "Planned"
    Bank:USD       100 USD @ 0.9 EUR
    Bank:EUR       -90 EUR

2026-10-20 price USD 32 NTD
`);
    expect(holdingQuotes(h, "USD")).toEqual(["USD", "NTD"]);
  });
});
