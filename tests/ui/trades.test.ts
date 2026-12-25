import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import type { Place } from "../../srcs/ledger/place";
import type { LedgerSettings } from "../../srcs/ui/settings";
import { CommodityInfo } from "../../srcs/ui/views/commodity";
import { contextOf, DECLARATIONS, ledger, surface, type FakeElement } from "../helpers";

/** Dollars, and AAPL bought and partly sold for them; gold of unknown cost. */
const TEXT = `${DECLARATIONS}
2026-01-01 * "Exchange"
    Bank:USD        3000 USD @ 30 NTD
    Bank:Checking  -90000 NTD

2026-01-02 * "Buy"
    Assets:Broker   10 AAPL @ 150 USD
    Bank:USD       -1500 USD

2026-01-03 * "A gift"
    Assets:Safe     2 GOLD
    Equity:Opening -2 GOLD

2026-01-04 price USD 32 NTD
2026-01-04 price AAPL 160 USD

2026-01-05 * "Sell"
    Assets:Broker  -4 AAPL @ 160 USD
    Bank:USD        640 USD
`;

function dialog(id: string, text = TEXT, settings: Partial<LedgerSettings> = {}) {
  const { el, html } = surface();
  const context = contextOf(ledger(text), { settings: { reportCommodity: "NTD", ...settings } });
  const revealed: Place[] = [];
  Object.assign(context.c.host, { reveal: (place: Place) => revealed.push(place) });
  const info = new CommodityInfo(id);
  const draw = (): void => {
    html.textContent = "";
    info.render(context.c, html);
  };
  context.redrawWith(draw);
  draw();
  return {
    ...context,
    el,
    revealed,
    draw,
    rows: (): FakeElement[] => el.all("hueke-holding"),
    row: (part: string): FakeElement => {
      const found = el.all("hueke-holding").find((r) => r.textContent.includes(part));
      if (!found) throw new Error(`no row with ${part}`);
      return found;
    },
  };
}

describe("the commodity dialog's holdings", () => {
  it("shows the quantity, cost, average cost and realized gain", () => {
    const text = dialog("AAPL").el.one("hueke-holding-facts").textContent;
    for (const part of ["6", "27,000", "4,500", "+2,480"]) expect(text).toContain(part);
    expect(text).not.toContain(t("holdings.unknownCost"));
  });

  it("says from which transaction on the cost is unknown", () => {
    const text = dialog("GOLD").el.one("hueke-holding-facts").textContent;
    expect(text).toContain(t("holdings.unknownCost"));
    expect(text).toContain(t("holdings.unknownSince", { record: "2026-01-03 A gift" }));
  });

  it("is left out for the report commodity, whose list has prices alone", () => {
    const { el, rows } = dialog("NTD");
    expect(el.all("hueke-holding-facts")).toEqual([]);
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().every((r) => r.classList.contains("hueke-trade-price"))).toBe(true);
  });
});

describe("the commodity dialog's quote", () => {
  it("changes for the holdings, the value and the trades together, from either menu", () => {
    for (const which of [0, 1]) {
      const { el, menus, row } = dialog("AAPL");
      el.all("hueke-menu-button")[which]?.fire("click");
      menus
        .at(-1)
        ?.find((m) => m.title === "USD")
        ?.onClick();
      expect(el.all("hueke-menu-button").map((b) => b.textContent)).toEqual(["USD", "USD"]);
      expect(el.one("hueke-holding-facts").textContent).toContain("900.00");
      expect(row(t("trades.buy")).textContent).toContain("1,500.00");
    }
  });

  it("counts the sales whose gain cannot be worked out", () => {
    const { el } = dialog(
      "GOLD",
      `${TEXT}
2026-01-06 * "Sell"
    Assets:Safe    -1 GOLD @ 100 NTD
    Bank:Checking   100 NTD
`,
    );
    expect(el.one("hueke-holding-facts").textContent).toContain(
      t("holdings.realizedPartial", { count: 1 }),
    );
  });
});

describe("the commodity dialog's trades and prices", () => {
  it("lists them together, the newest first", () => {
    const [sold, price, bought, ...more] = dialog("AAPL").rows();
    expect(more).toEqual([]);
    for (const part of [t("trades.sell"), "160.00 USD", "+2,480", "2026-01-05 Sell"])
      expect(sold?.textContent).toContain(part);
    expect(price?.textContent).toContain(`2026-01-04 ${t("commodity.history.record")}`);
    for (const part of [t("trades.buy"), "4,500", "150.00 USD", "45,000", "2026-01-02 Buy"])
      expect(bought?.textContent).toContain(part);
  });

  it("shows the unit price of one bought with only a cost written", () => {
    const { row } = dialog(
      "VT",
      `${DECLARATIONS}
2026-01-01 * "Buy"
    Assets:Broker   10 VT {100 NTD}
    Bank:Checking  -1000 NTD
`,
    );
    expect(row(t("trades.buy")).textContent).toContain("10 × 100");
  });

  it("writes no gain for what moved out, only its average cost", () => {
    const row = dialog("USD").row(t("trades.out"));
    expect(row.one("hueke-amount").textContent).toBe("");
    expect(row.textContent).toContain(t("trades.average"));
  });

  it("still says so when the cost of what moved out is unknown", () => {
    const { row } = dialog(
      "GOLD",
      `${TEXT}
2026-01-06 * "Given away"
    Assets:Safe    -1 GOLD
    Equity:Opening  1 GOLD
`,
    );
    expect(row("Given away").textContent).toContain(t("trades.out"));
    expect(row("Given away").textContent).toContain(t("holdings.unknownCost"));
  });

  it("opens a trade's transaction, and a price record's line", () => {
    const { c, row, popups, revealed } = dialog("AAPL");
    const bought = c.ledger.transactions.find((x) => x.effective.literal === "2026-01-02");
    row("2026-01-02").fire("click");
    expect(popups).toEqual([{ kind: "transaction", id: bought?.id }]);
    row("2026-01-04").fire("click");
    expect(popups).toHaveLength(1);
    expect(revealed).toHaveLength(1);
  });

  it("draws twenty at first, then more, and as many when drawn again", () => {
    const prices = Array.from(
      { length: 28 },
      (_, i) => `2026-02-${String(i + 1).padStart(2, "0")} price AAPL ${String(161 + i)} USD\n`,
    ).join("");
    const { el, rows, draw } = dialog("AAPL", `${TEXT}\n${prices}`);
    expect(rows()).toHaveLength(20);
    el.tags("button").at(-1)?.fire("click");
    expect(rows()).toHaveLength(31);
    draw();
    expect(rows()).toHaveLength(31);
  });
});

describe("the commodity dialog's prices", () => {
  it("converts by the reference rates without listing them", () => {
    const { el } = dialog(
      "USD",
      `${DECLARATIONS}
2026-01-01 * "Opening"
    Bank:USD        100 USD
    Equity:Opening -100 USD
`,
    );
    expect(el.textContent).toContain(t("commodity.value.reference"));
    expect(el.textContent).not.toContain("JPY");
    expect(el.all("hueke-price-fallback")).toEqual([]);
  });
});
