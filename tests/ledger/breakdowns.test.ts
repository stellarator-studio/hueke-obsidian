import { query } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  breakdownNames,
  breakdownsByUse,
  figureText,
  lineInCommodities,
  lineTotal,
  quantityText,
  totalsByCommodity,
} from "../../srcs/ledger/breakdowns";
import { DEFAULT_DISPLAY, presenter } from "../../srcs/ledger/display";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
commodity JPY
    precision 0

2026-10-12 * "Lunch" @seven
    Expenses:Food       120 NTD
        - Bento  = 95 NTD
        - Egg  = 25 NTD
    Expenses:Drinks      45 NTD
        - Black tea  1 * 45 NTD = 45 NTD
    Assets:Cash        -165 NTD

2026-10-20 * "Afternoon tea" @lawson
    Expenses:Drinks      80 NTD
        - Black tea  2 * 40 NTD
    Assets:Cash         -80 NTD

2026-11-02 * "Tokyo lunch" @matsuya
    Expenses:Food     1200 JPY @@ 260 NTD
        - Ramen  = 1000 JPY
        - Black tea  = 43 NTD
        - Napkins
    Assets:Cash        -260 NTD

2026-12-01 ! "Planned dinner"
    Expenses:Food       300 NTD
        - Hotpot  = 300 NTD
    Assets:Cash        -300 NTD
`);
const show = presenter(hueke, DEFAULT_DISPLAY);

/** The lines with one name, as Core lists them. */
const lines = (name: string) =>
  query(hueke)
    .breakdown(name)
    .breakdownLines()
    .map((r) => r.line);

describe("breakdown names", () => {
  it("lists every name of the occurred transactions once, by code point, with its lines", () => {
    expect(breakdownNames(hueke)).toEqual([
      { name: "Bento", count: 1 },
      { name: "Black tea", count: 3 },
      { name: "Egg", count: 1 },
      { name: "Napkins", count: 1 },
      { name: "Ramen", count: 1 },
    ]);
  });

  it("puts the names with the most lines first", () => {
    expect(breakdownsByUse(hueke).map((x) => x.name)).toEqual([
      "Black tea",
      "Bento",
      "Egg",
      "Napkins",
      "Ramen",
    ]);
  });
});

describe("a line's figures", () => {
  it("takes the total as written", () => {
    const [lunch] = lines("Black tea");
    expect(lunch && lineTotal(lunch)).toEqual({ value: "45", commodity: "NTD", derived: false });
  });

  it("works a missing total out from quantity × unit price, marked as derived", () => {
    const [, tea] = lines("Black tea");
    expect(tea && lineTotal(tea)).toEqual({ value: "80", commodity: "NTD", derived: true });
  });

  it("has no total without one written or both quantity and unit price", () => {
    const [napkins] = lines("Napkins");
    expect(napkins && lineTotal(napkins)).toBeUndefined();
    expect(napkins && lineInCommodities(napkins, ["NTD"])).toBe(false);
  });

  it("is in the commodity written on it, whatever the posting's amount", () => {
    expect(lines("Black tea").map((x) => lineInCommodities(x, ["NTD"]))).toEqual([
      true,
      true,
      true,
    ]);
    expect(lines("Ramen").map((x) => lineInCommodities(x, ["JPY"]))).toEqual([true]);
  });

  it("is in a chosen commodity only when written in it", () => {
    const [ramen] = lines("Ramen");
    const [napkins] = lines("Napkins");
    if (!ramen || !napkins) throw new Error("missing lines");
    expect(lineInCommodities(ramen, [])).toBe(true);
    expect(lineInCommodities(ramen, ["JPY"])).toBe(true);
    expect(lineInCommodities(ramen, ["NTD"])).toBe(false);
    expect(lineInCommodities(napkins, [])).toBe(true);
    expect(lineInCommodities(napkins, ["NTD"])).toBe(false);
  });
});

describe("a line as text", () => {
  it("writes the quantity with its unit, and a figure with its commodity", () => {
    const [lunch] = lines("Black tea");
    if (!lunch?.quantity || !lunch.unitPrice) throw new Error("missing figures");
    expect(quantityText(lunch.quantity)).toBe("1");
    expect(figureText(lunch.unitPrice, show)).toBe("45 NTD");
  });

  it("hides the number of a figure, not its commodity", () => {
    const hidden = presenter(hueke, { ...DEFAULT_DISPLAY, hideAmounts: true });
    expect(figureText({ value: "45", commodity: "NTD" }, hidden)).toBe("**** NTD");
    expect(figureText({ value: "45" }, hidden)).toBe("****");
  });

  it("writes a figure as amounts are written, rounded past its commodity's precision", () => {
    expect(figureText({ value: "1000/3", commodity: "NTD" }, show)).toBe("333.33 NTD");
    expect(figureText({ value: "12.3456" }, show)).toBe("12.35");
  });
});

describe("totals by commodity", () => {
  it("adds written and derived totals per commodity, never converted", () => {
    const all = query(hueke)
      .accounts("Expenses")
      .breakdownLines()
      .map((r) => r.line);
    expect(totalsByCommodity(all)).toEqual([
      { value: "1000", commodity: "JPY" },
      { value: "288", commodity: "NTD" },
    ]);
  });

  it("keeps totals written without a commodity apart, first", () => {
    const h = ledger(`${DECLARATIONS}
2026-10-12 * "Breakfast"
    Expenses:Food     200 NTD
        - Toast  = 65 NTD
        - Bubble tea  3 cups * 40
        - Discount  = -10
    Assets:Cash      -200 NTD
`);
    const all = query(h)
      .breakdownLines()
      .map((r) => r.line);
    expect(totalsByCommodity(all)).toEqual([{ value: "110" }, { value: "65", commodity: "NTD" }]);
  });

  it("adds each total as given, such as with its sign as shown for its account", () => {
    const h = ledger(`${DECLARATIONS}
account-root Expenses expense
account-root Income income

2026-10-12 * "Market"
    Expenses:Food     100 NTD
        - Apples  = 100 NTD
    Income:Sales     -40 NTD
        - Old books  = -40 NTD
    Assets:Cash      -60 NTD
`);
    const rows = query(h).breakdownLines();
    const flipped = presenter(h, { ...DEFAULT_DISPLAY, flipIncomeExpense: true });
    expect(
      totalsByCommodity(
        rows.map((r) => r.line),
        (total, i) =>
          flipped.shown(
            { value: total.value, commodity: total.commodity ?? "" },
            rows[i]?.posting.account,
          ).value,
      ),
    ).toEqual([{ value: "-60", commodity: "NTD" }]);
    expect(figureText({ value: "100", commodity: "NTD" }, flipped, "Expenses:Food")).toBe(
      "-100 NTD",
    );
    expect(figureText({ value: "100", commodity: "NTD" }, flipped)).toBe("100 NTD");
  });
});
