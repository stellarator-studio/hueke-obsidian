import { describe, expect, it } from "vitest";
import { tradeEntries, tradeHistory } from "../../srcs/ledger/trades";
import { DECLARATIONS, ledger } from "../helpers";

const AT = "2026-10-31";

/** Dollars bought with NTD; AAPL bought and partly sold for dollars. */
const LEDGER = ledger(`${DECLARATIONS}
2026-10-01 * "Exchange"
    Bank:USD        3000 USD @ 30 NTD
    Bank:Checking  -90000 NTD

2026-10-02 * "Buy"
    Assets:Broker   10 AAPL @ 150 USD
    Bank:USD       -1500 USD

2026-10-20 price USD 32 NTD
2026-10-20 price AAPL 160 USD

2026-10-21 * "Sell"
    Assets:Broker  -4 AAPL @ 160 USD
    Bank:USD        640 USD
`);

/** A stock of unknown cost, a gift before the ledger has any price of it, then more bought. */
const gift = (after = ""): ReturnType<typeof ledger> =>
  ledger(`${DECLARATIONS}
2026-10-01 * "A gift"
    Assets:Broker   2 VT
    Equity:Opening -2 VT

2026-10-02 * "Buy"
    Assets:Broker   10 VT @ 100 NTD
    Bank:Checking  -1000 NTD
${after}`);

const kinds = (h: ReturnType<typeof tradeHistory>): string[] =>
  h.trades.map((r) => `${r.kind} ${r.quantity}`);

describe("tradeHistory", () => {
  it("gives what is held, its cost and the gains, over the trades with the newest first", () => {
    const h = tradeHistory(LEDGER, "AAPL", "NTD", AT);
    // Bought at 150 USD at 30 NTD, sold at 160 USD at 32 NTD.
    expect(h).toMatchObject({
      quantity: "6",
      cost: "27000",
      averageCost: "4500",
      realized: "2480",
      unrealizable: 0,
    });
    expect(h.unknownSince).toBeUndefined();
    expect(kinds(h)).toEqual(["sell -4", "buy 10"]);
  });

  it("tells what has a price of its own from what only moved in or out", () => {
    const h = tradeHistory(LEDGER, "USD", "NTD", AT);
    expect(kinds(h)).toEqual(["in 640", "out -1500", "buy 3000"]);
    expect(h.trades[1]?.realized).toBe("0");
  });

  it("stops at the end of the day asked for", () => {
    expect(kinds(tradeHistory(LEDGER, "AAPL", "NTD", "2026-10-20"))).toEqual(["buy 10"]);
    expect(tradeHistory(LEDGER, "AAPL", "NTD", "2026-10-01")).toEqual({
      quantity: "0",
      unrealizable: 0,
      trades: [],
    });
  });

  it("names the trade from which on the cost is unknown, and counts sales without a gain", () => {
    const h = tradeHistory(
      gift(`
2026-10-03 * "Sell"
    Assets:Broker  -1 VT @ 120 NTD
    Bank:Checking   120 NTD
`),
      "VT",
      "NTD",
      AT,
    );
    expect(h.quantity).toBe("11");
    expect(h).not.toHaveProperty("cost");
    expect(h).not.toHaveProperty("realized");
    expect(h.unrealizable).toBe(1);
    expect(h.unknownSince?.effective.literal).toContain("2026-10-01");
  });

  it("knows the cost again once all was sold and more is bought", () => {
    const h = tradeHistory(
      gift(`
2026-10-03 * "Sell all"
    Assets:Broker  -12 VT @ 120 NTD
    Bank:Checking   1440 NTD

2026-10-04 * "Buy again"
    Assets:Broker   1 VT @ 130 NTD
    Bank:Checking  -130 NTD
`),
      "VT",
      "NTD",
      AT,
    );
    expect(h.cost).toBe("130");
    expect(h).not.toHaveProperty("unknownSince");
  });

  it("starts afresh with what is held after less than nothing was", () => {
    const h = tradeHistory(
      ledger(`${DECLARATIONS}
2026-10-01 * "Lent"
    Assets:Broker  -5 VT
    Equity:Opening  5 VT

2026-10-02 * "A gift"
    Assets:Broker   8 VT
    Equity:Opening -8 VT
`),
      "VT",
      "NTD",
      AT,
    );
    expect(h.quantity).toBe("3");
    expect(h.unknownSince?.effective.literal).toContain("2026-10-02");
  });
});

describe("tradeEntries", () => {
  /** Each entry: the trade's kind or "price", its day, and the price it has in the ledger. */
  const entries = (text: ReturnType<typeof ledger>, commodity: string, quote = "NTD"): string[] =>
    tradeEntries(text, commodity, tradeHistory(text, commodity, quote, AT).trades).map((e) =>
      [
        e.trade?.kind ?? "price",
        (e.trade ?? e.price).effective.literal.slice(0, 10),
        ...(e.price ? [e.price.unitPrice, e.price.quote] : []),
      ].join(" "),
    );

  it("puts trades and other prices in one list, a trade's own price with it", () => {
    expect(entries(LEDGER, "AAPL")).toEqual([
      "sell 2026-10-21 160 USD",
      "price 2026-10-20 160 USD",
      "buy 2026-10-02 150 USD",
    ]);
  });

  it("leaves out prices read the other way round in what the ledger prices nothing in", () => {
    const list = entries(LEDGER, "USD");
    expect(list).toEqual([
      "in 2026-10-21",
      "price 2026-10-20 32 NTD",
      "out 2026-10-02",
      "buy 2026-10-01 30 NTD",
    ]);
  });

  it("orders by Core's times: a day after its hours, a record after the postings of its time", () => {
    const list = entries(
      ledger(`${DECLARATIONS}
2026-10-01 * "Sell"
    Assets:Broker  -4 VT @ 110 NTD
    Bank:Checking   440 NTD

2026-10-01T09:00 * "Buy"
    Assets:Broker   10 VT @ 100 NTD
    Bank:Checking  -1000 NTD

2026-10-01 price VT 120 NTD
2026-10-01T09:00 price VT 105 NTD
`),
      "VT",
    );
    expect(list).toEqual([
      "price 2026-10-01 120 NTD",
      "sell 2026-10-01 110 NTD",
      "price 2026-10-01 105 NTD",
      "buy 2026-10-01 100 NTD",
    ]);
  });

  it("keeps a price of a posting that is no trade, beside a trade of its transaction", () => {
    const list = entries(
      ledger(`${DECLARATIONS}
2026-10-01 * "Trip"
    Expenses:Travel  100 USD @ 32 NTD
    Assets:Cash      -60 USD
    Bank:Checking  -1280 NTD
`),
      "USD",
    );
    expect([...list].sort()).toEqual(["out 2026-10-01", "price 2026-10-01 32 NTD"]);
  });

  it("lists the prices alone without trades", () => {
    expect(tradeEntries(LEDGER, "AAPL", []).map((e) => [e.trade, e.price?.unitPrice])).toEqual([
      [undefined, "160"],
      [undefined, "160"],
      [undefined, "150"],
    ]);
  });
});
