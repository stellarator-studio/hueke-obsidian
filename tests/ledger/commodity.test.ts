import { describe, expect, it } from "vitest";
import { Hueke, check, parse, type Commodity } from "@hueke/hueke";
import { commodityDetails } from "../../srcs/ledger/commodity";
import { NO_FILTERS, queryFeed } from "../../srcs/ledger/filters";
import { DECLARATIONS, ledger } from "../helpers";

/** The details of a commodity, with every diagnostic Core reports on the ledger. */
function details(hueke: Hueke, id: string) {
  return commodityDetails(hueke, check(hueke), id);
}

/** A commodity of a ledger, failing the test when there is none. */
function commodityOf(hueke: Hueke, id: string): Commodity {
  const commodity = hueke.commodities.find((c) => c.id === id);
  if (!commodity) throw new Error(`no commodity ${id}`);
  return commodity;
}

const STOCKS = ledger(`${DECLARATIONS}
commodity TWSE
    display-name "Taiwan Stock Exchange"
    format {amount} shares ({leaf})
    precision 0
commodity TWSE:2330
commodity TWSE:0050
    display-name "Yuanta Taiwan 50"
    precision 2

2026-10-11 * "Buy"
    Assets:Broker    10 TWSE:0050 @ 190 NTD
    Assets:Cash    -1900 NTD

2026-10-12 * "Buy"
    Assets:Broker    5 TWSE:2330 @ 1000 NTD
    Assets:Broker    1 NYSE:IBM @ 7000 NTD
    Assets:Cash    -12000 NTD
`);

describe("commodityDetails", () => {
  it("gives the commodity as Core has it", () => {
    expect(details(STOCKS, "TWSE:0050")?.commodity).toBe(commodityOf(STOCKS, "TWSE:0050"));
  });

  it("is undefined for a code the ledger does not have", () => {
    expect(details(STOCKS, "TWSE:9999")).toBeUndefined();
  });

  it("gives where a commodity is declared, and none for one only used", () => {
    expect(details(STOCKS, "TWSE")?.place).toEqual({ source: "main.hueke", line: 15, column: 1 });
    const used = details(STOCKS, "NYSE:IBM");
    expect(used).toBeDefined();
    expect(used).not.toHaveProperty("place");
  });

  it("takes the root module's declaration, not one in an included module", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse(
        "main.hueke",
        `commodity NTD
option timezone Asia/Taipei
include stocks.hueke

2026-10-11 * "Buy"
    Assets:Broker    10 TWSE @ 190 NTD
    Assets:Cash    -1900 NTD
`,
      ),
    );
    // Declarations in an included module are not read, but they stand at the same offsets as
    // the root's: the code tells them apart.
    hueke.load("stocks.hueke", parse("stocks.hueke", "commodity TWSE\ncommodity NTD\n"));
    hueke.init("main.hueke");
    expect(details(hueke, "NTD")?.place).toEqual({ source: "main.hueke", line: 1, column: 1 });
    expect(details(hueke, "TWSE")).not.toHaveProperty("place");
  });

  it("says whether the parent is a commodity of the ledger", () => {
    expect(details(STOCKS, "TWSE:0050")?.parentListed).toBe(true);
    // NYSE is only the code above NYSE:IBM, never declared nor used.
    expect(commodityOf(STOCKS, "NYSE:IBM").parent).toBe("NYSE");
    expect(details(STOCKS, "NYSE:IBM")?.parentListed).toBe(false);
    expect(details(STOCKS, "TWSE")?.parentListed).toBe(false);
  });

  it("lists the commodities directly under it by code point", () => {
    const hueke = ledger(`${DECLARATIONS}
commodity TWSE
commodity TWSE:etf
commodity TWSE:2330
commodity TWSE:0050
commodity TWSE:0050:odd
`);
    expect(details(hueke, "TWSE")?.children).toEqual(["TWSE:0050", "TWSE:2330", "TWSE:etf"]);
    expect(details(hueke, "TWSE:0050")?.children).toEqual(["TWSE:0050:odd"]);
    expect(details(hueke, "TWSE:2330")?.children).toEqual([]);
  });

  it("writes 1234 through the format, padded to the commodity's precision", () => {
    expect(details(STOCKS, "TWSE")?.example).toBe("1,234 shares (TWSE)");
    // The format is inherited; the leaf and the precision are the commodity's own.
    expect(details(STOCKS, "TWSE:2330")?.example).toBe("1,234 shares (2330)");
    expect(details(STOCKS, "TWSE:0050")?.example).toBe("1,234.00 shares (0050)");
  });

  it("writes the example with the ledger's marks", () => {
    const hueke = ledger(`option timezone Asia/Taipei
option decimal-mark ,
option group-mark .

commodity EUR
    precision 2
    format € {amount}
`);
    expect(details(hueke, "EUR")?.example).toBe("€ 1.234,00");
  });

  it("has no example without a format", () => {
    expect(details(STOCKS, "NTD")).not.toHaveProperty("example");
  });

  it("gives the diagnostics on its declaration and no other", () => {
    const hueke = ledger(`${DECLARATIONS}
commodity TWD
    alias NTD suffix
commodity CAMERA
    item
commodity CAMERA:body
    precision 2
commodity CAMERA:lens
    precision 1
`);
    const codes = (id: string): string[] | undefined =>
      details(hueke, id)?.diagnostics.map((d) => d.code);
    expect(codes("TWD")).toEqual(["commodity.alias-conflict"]);
    expect(codes("CAMERA:body")).toEqual(["commodity.item-precision"]);
    expect(codes("CAMERA:lens")).toEqual(["commodity.item-precision"]);
    expect(codes("CAMERA")).toEqual([]);
    expect(codes("NTD")).toEqual([]);
  });

  it("gives no diagnostics to a commodity only used", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food     300 JPY
    Assets:Cash
`);
    expect(details(hueke, "JPY")?.diagnostics).toEqual([]);
  });

  it("counts the transactions the query tab lists for the commodity alone", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Exchange"
    Assets:Cash     100 USD @ 32 NTD
    Assets:Cash   -3200 NTD

2026-10-12 * "Coffee"
    Expenses:Food     3 USD
    Assets:Cash      -3 USD

2026-10-13 * "Lunch"
    Expenses:Food     300 NTD
    Assets:Cash      -300 NTD

2026-12-01 ! "Planned trip"
    Expenses:Travel    500 USD
    Assets:Cash       -500 USD

2026-10-20 * "Taxi"
    Expenses:Transport    10 USD
    Assets:Cash          -10 USD
`);
    const listed = (id: string): number =>
      queryFeed(hueke, { ...NO_FILTERS, commodity: id }).length;
    for (const id of ["USD", "NTD"]) expect(details(hueke, id)?.transactions).toBe(listed(id));
    // Kept per ledger and code: asking again gives the same count.
    expect(details(hueke, "USD")?.transactions).toBe(details(hueke, "USD")?.transactions);
    // Occurred transactions with a posting amount in it; not the planned one.
    expect(details(hueke, "USD")?.transactions).toBe(3);
    // The exchange names NTD only as a price, yet balances with an NTD posting.
    expect(details(hueke, "NTD")?.transactions).toBe(2);
  });

  it("does not count a transaction that names the commodity only as a price", () => {
    const priced = ledger(`${DECLARATIONS}
2026-10-11 * "Gift card"
    Assets:Card    1 GIFT @ 500 NTD
    Equity:Gifts  -1 GIFT @ 500 NTD
`);
    expect(details(priced, "NTD")?.transactions).toBe(
      queryFeed(priced, { ...NO_FILTERS, commodity: "NTD" }).length,
    );
    expect(details(priced, "NTD")?.transactions).toBe(0);
  });
});
