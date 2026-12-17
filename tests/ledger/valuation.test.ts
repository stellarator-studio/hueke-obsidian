import { describe, expect, it } from "vitest";
import { Hueke, parse, prices } from "@hueke/hueke";
import {
  fallbackRows,
  historyQuotes,
  priceFile,
  reportCommodity,
  valueNow,
  withFallback,
} from "../../srcs/ledger/valuation";
import { ledgerSettingsFrom } from "../../srcs/ui/settings";
import { DECLARATIONS, ledger } from "../helpers";

const EXCHANGE = ledger(`${DECLARATIONS}
2026-10-01 * "Exchange"
    Bank:USD        1000 USD @ 32 NTD
    Bank:Checking  -32000 NTD

2026-10-10 * "Lunch"
    Expenses:Food    200 NTD
    Assets:Cash     -200 NTD

2026-10-15 price USD 32.5 NTD
`);

describe("reportCommodity", () => {
  it("is the setting when the ledger has that commodity", () => {
    expect(reportCommodity(EXCHANGE, " USD ")).toBe("USD");
  });
  it("is otherwise the commodity with the most postings", () => {
    expect(reportCommodity(EXCHANGE, "")).toBe("NTD");
    expect(reportCommodity(EXCHANGE, "EUR")).toBe("NTD");
  });
  it("is the first by code among ties, and none without postings", () => {
    const tie = ledger(`${DECLARATIONS}
2026-10-01 * "Exchange"
    Bank:USD        1000 USD @ 32 NTD
    Bank:Checking  -32000 NTD
`);
    expect(reportCommodity(tie, "")).toBe("NTD");
    expect(reportCommodity(ledger(DECLARATIONS), "")).toBeUndefined();
  });
});

describe("priceFile", () => {
  it("is the setting when it is a module of the ledger, else the root", () => {
    const h = new Hueke();
    h.load("main.hueke", parse("main.hueke", 'option timezone UTC\ninclude "prices.hueke"\n'));
    h.load("prices.hueke", parse("prices.hueke", "2026-10-15 price USD 32 NTD\n"));
    h.init("main.hueke");
    expect(priceFile(h, "prices.hueke")).toBe("prices.hueke");
    expect(priceFile(h, "other.hueke")).toBe("main.hueke");
    expect(priceFile(h, "")).toBe("main.hueke");
  });
});

describe("the fallback table", () => {
  const table = [
    { commodity: "JPY", quote: "NTD", unitPrice: "0.21" },
    { commodity: "USD", quote: "NTD", unitPrice: "32" },
  ];
  it("gives one commodity's rows", () => {
    expect(fallbackRows(table, "JPY")).toEqual([table[0]]);
  });
  it("sets a row, replacing one of the same pair either way round", () => {
    expect(withFallback(table, "NTD", "JPY", "4.7")).toEqual([
      table[1],
      { commodity: "NTD", quote: "JPY", unitPrice: "4.7" },
    ]);
  });
  it("removes a row", () => {
    expect(withFallback(table, "JPY", "NTD")).toEqual([table[1]]);
  });
  it("is read back from the settings without rows Core would refuse", () => {
    const s = ledgerSettingsFrom({
      fallbackPrices: [
        ...table,
        { commodity: "USD", quote: "USD", unitPrice: "1" },
        { commodity: "EUR", quote: "NTD", unitPrice: "0" },
        { commodity: "EUR", quote: "NTD", unitPrice: "35 NTD" },
        "JPY",
      ],
      reportCommodity: "NTD",
      priceFile: "prices.hueke",
    });
    expect(s.fallbackPrices).toEqual(table);
    expect(s.reportCommodity).toBe("NTD");
    expect(s.priceFile).toBe("prices.hueke");
    expect(ledgerSettingsFrom({}).fallbackPrices).toEqual([]);
  });
  it("keeps the first row of a pair written twice, either way round", () => {
    const s = ledgerSettingsFrom({
      fallbackPrices: [
        ...table,
        { commodity: "JPY", quote: "NTD", unitPrice: "0.2" },
        { commodity: "NTD", quote: "USD", unitPrice: "0.03" },
      ],
    });
    expect(s.fallbackPrices).toEqual(table);
    // Core takes the table as it is read back.
    expect(valueNow(EXCHANGE, "JPY", "NTD", s.fallbackPrices)?.unitPrice).toBe("0.21");
  });
});

describe("prices", () => {
  it("gives the history of a commodity and the commodities it is priced in", () => {
    const rows = prices(EXCHANGE, { commodity: "USD" });
    expect(rows.map((r) => `${r.effective.literal} ${r.unitPrice} ${r.basis}`)).toEqual([
      "2026-10-01 32 posting",
      "2026-10-15 32.5 price",
    ]);
    expect(historyQuotes(rows)).toEqual(["NTD"]);
  });
  it("values today from the ledger, the fallback table or a price tried out", () => {
    expect(valueNow(EXCHANGE, "USD", "NTD", [])).toMatchObject({
      unitPrice: "32.5",
      basis: "ledger",
    });
    const fallback = [{ commodity: "JPY", quote: "NTD", unitPrice: "0.21" }];
    expect(valueNow(EXCHANGE, "JPY", "NTD", [])).toBeUndefined();
    expect(valueNow(EXCHANGE, "JPY", "NTD", fallback)).toMatchObject({
      unitPrice: "0.21",
      basis: "fallback",
    });
    expect(valueNow(EXCHANGE, "USD", "NTD", fallback, "33")).toMatchObject({
      unitPrice: "33",
      basis: "override",
    });
  });
});
