import { describe, expect, it } from "vitest";
import { priceAt } from "@hueke/hueke";
import {
  isReference,
  REFERENCE_RATES,
  referenceRows,
  withReference,
} from "../../srcs/ledger/rates";
import { DECLARATIONS, ledger } from "../helpers";

describe("the reference rates", () => {
  it("price each currency in US dollars, once per pair", () => {
    expect(REFERENCE_RATES.every((e) => e.commodity === "USD")).toBe(true);
    expect(new Set(REFERENCE_RATES.map((e) => e.quote)).size).toBe(REFERENCE_RATES.length);
    expect(referenceRows("JPY")).toEqual([{ commodity: "USD", quote: "JPY", unitPrice: "145" }]);
  });
  it("come after the fallback prices, which win for the same pair", () => {
    const own = [{ commodity: "JPY", quote: "USD", unitPrice: "0.007" }];
    const table = withReference(own);
    expect(table[0]).toEqual(own[0]);
    expect(table.filter((e) => e.quote === "JPY" || e.commodity === "JPY")).toEqual(own);
    expect(isReference(own, { commodity: "USD", quote: "JPY" })).toBe(false);
    expect(isReference(own, { commodity: "NTD", quote: "USD" })).toBe(true);
    expect(isReference(own, { commodity: "NTD", quote: "XAU" })).toBe(false);
  });
  it("convert what the ledger has nothing for, through the dollar", () => {
    const h = ledger(DECLARATIONS);
    const q = priceAt(h, {
      commodity: "JPY",
      quote: "NTD",
      at: "2026-11-27",
      fallback: withReference([]),
    });
    expect(q?.basis).toBe("fallback");
    expect(q?.steps.map((s) => `${s.commodity} ${s.quote}`)).toEqual(["JPY USD", "USD NTD"]);
    expect(q?.unitPrice).toBe("6/29");
  });
});
