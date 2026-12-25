import { describe, expect, it } from "vitest";
import { t } from "../../srcs/i18n";
import { today } from "../../srcs/ledger/calendar";
import type { LedgerSettings } from "../../srcs/ui/settings";
import { PlanningTab } from "../../srcs/ui/views/planning";
import { contextOf, DECLARATIONS, focused, ledger, surface, type FakeElement } from "../helpers";

/** Dollars, AAPL bought with some of them, and gold of unknown cost and value. */
const TEXT = `${DECLARATIONS}
commodity AAPL
    display-name Apple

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
`;

function planning(text = TEXT, settings: Partial<LedgerSettings> = {}) {
  const { el, html } = surface();
  const context = contextOf(ledger(text), {
    settings: { reportCommodity: "NTD", ...settings },
  });
  const tab = new PlanningTab();
  const draw = (): void => {
    html.textContent = "";
    tab.render(context.c, html);
  };
  context.redrawWith(draw);
  draw();
  const row = (commodity: string): FakeElement => {
    const found = el.all("hueke-holding").find((r) => r.dataset.commodity === commodity);
    if (!found) throw new Error(`no row of ${commodity}`);
    return found;
  };
  const press = (label: string): void => {
    const button = el
      .one("hueke-holding-trial")
      .tags("button")
      .find((b) => b.textContent === label);
    if (!button) throw new Error(`no button ${label}`);
    button.fire("click");
  };
  const field = (): FakeElement => {
    const [input] = el.one("hueke-holding-trial").tags("input");
    if (!input) throw new Error("no field for the price");
    return input;
  };
  return {
    ...context,
    el,
    tab,
    draw,
    row,
    field,
    press,
    rows: () => el.all("hueke-holding").map((r) => r.dataset.commodity),
    /** The leading figures of the two cards. */
    totals: () => el.all("hueke-kpi-value").map((x) => x.textContent),
    /** Opens a commodity's field, when it is not, and tries a price. */
    attempt: (commodity: string, price: string): void => {
      if (row(commodity).getAttribute("aria-expanded") !== "true") row(commodity).fire("click");
      field().type(price);
      press(t("commodity.adjust.try"));
    },
    /** Chooses an entry of the menu of what the holdings are valued in. */
    value: (commodity: string): void => {
      el.one("hueke-menu-button").fire("click");
      const entry = context.menus.at(-1)?.find((m) => m.title === commodity);
      if (!entry) throw new Error(`no entry ${commodity}`);
      entry.onClick();
    },
  };
}

describe("PlanningTab", () => {
  it("shows the totals as of today over a row a commodity, the largest value first", () => {
    const { el, rows, row, totals } = planning();
    expect(el.textContent).toContain(t("holdings.at", { date: today() }));
    expect(totals()).toEqual(["99,200 NTD", "+9,200 NTD"]);
    expect(el.one("hueke-kpi-versus").textContent).toBe("+10%");
    expect(el.one("hueke-kpi-parts").textContent).toBe(`${t("transaction.cost")}90,000`);
    expect(rows()).toEqual(["AAPL", "USD", "GOLD"]);
    const text = row("AAPL").textContent;
    for (const part of ["Apple", "51,200", "10 × 5,120", "+6,200"]) expect(text).toContain(part);
    expect(el.textContent).not.toContain(t("holdings.trying"));
  });

  it("says what is unknown, and what the totals leave out", () => {
    const { el, row } = planning();
    expect(row("GOLD").textContent).toContain(t("commodity.value.none"));
    expect(row("GOLD").textContent).toContain(t("holdings.unknownCost"));
    expect(el.textContent).toContain(t("holdings.leftOut", { commodities: "GOLD" }));
    expect(el.textContent).toContain(t("overview.leftOut", { commodities: "GOLD" }));
  });

  it("writes a dash, not zero, for totals of which nothing is known", () => {
    const { totals } = planning(`${DECLARATIONS}
2026-01-03 * "A gift"
    Assets:Safe     2 GOLD
    Equity:Opening -2 GOLD
`);
    expect(totals()).toEqual(["–", "–"]);
  });

  it("says when there is nothing to list", () => {
    expect(planning(DECLARATIONS).el.textContent).toContain(t("holdings.empty"));
    const { el } = planning(`${DECLARATIONS}
2026-01-01 * "Pay"
    Assets:Cash     100 NTD
    Income:Salary  -100 NTD
`);
    expect(el.textContent).toContain(t("holdings.empty"));
    expect(el.all("hueke-kpis")).toEqual([]);
  });

  it("names where a unit price is from when not from the ledger", () => {
    const text = `${DECLARATIONS}
2026-01-01 * "Left over"
    Assets:Cash     100 USD
    Equity:Opening -100 USD
`;
    expect(planning(text).row("USD").textContent).toContain(t("commodity.step.reference"));
    const own = planning(text, {
      fallbackPrices: [{ commodity: "USD", quote: "NTD", unitPrice: "33" }],
    });
    expect(own.row("USD").textContent).toContain(t("commodity.step.fallback"));
    expect(planning().row("USD").textContent).not.toContain(t("commodity.step.fallback"));
  });

  it("writes a unit price with enough places to give the value beside it", () => {
    const { row } = planning(`${DECLARATIONS}
commodity JPY
    precision 0
2026-01-01 * "Exchange"
    Assets:Cash      50000 JPY @@ 10820 NTD
    Bank:Checking   -10820 NTD
`);
    expect(row("JPY").textContent).toContain("50,000 × 0.2164");
  });

  it("hides every figure with amounts hidden, a price tried out too", () => {
    const { el, row, field } = planning(TEXT, { hideAmounts: true });
    row("AAPL").fire("click");
    field().type("6000");
    field().fire("keydown", { key: "Enter" });
    expect(field().value).toBe("");
    expect(el.one("hueke-holdings").textContent).not.toMatch(/\d/);
    expect(el.one("hueke-kpis").textContent).not.toMatch(/\d/);
    const titles = [...el.all("hueke-holding"), ...el.all("hueke-kpi")]
      .flatMap((x) => x.tags("span"))
      .map((x) => x.getAttribute("title") ?? "");
    expect(titles.join("")).not.toMatch(/\d/);
  });
});

describe("a price tried out", () => {
  it("counts in the row and the totals until cleared", () => {
    const { el, row, totals, attempt, press } = planning();
    attempt("AAPL", "6000");
    expect(row("AAPL").textContent).toContain("60,000");
    expect(row("AAPL").textContent).toContain(t("commodity.step.override"));
    expect(totals()).toEqual(["108,000 NTD", "+18,000 NTD"]);
    expect(el.textContent).toContain(t("holdings.trying"));
    press(t("commodity.adjust.clear"));
    expect(totals()).toEqual(["99,200 NTD", "+9,200 NTD"]);
    expect(el.textContent).not.toContain(t("holdings.trying"));
  });

  it("can be tried with Enter, but not while text is being composed", () => {
    const { row, field, totals } = planning();
    row("AAPL").fire("click");
    field().type("6000");
    field().fire("keydown", { key: "Enter", isComposing: true });
    expect(totals()[0]).toBe("99,200 NTD");
    field().fire("keydown", { key: "Enter" });
    expect(totals()[0]).toBe("108,000 NTD");
  });

  it("stays while another is tried, and is in the field when its row opens again", () => {
    const { el, row, field, attempt } = planning();
    attempt("AAPL", "6000");
    attempt("USD", "40");
    expect(el.all("hueke-holding-trial")).toHaveLength(1);
    expect(row("AAPL").textContent).toContain("60,000");
    expect(row("USD").textContent).toContain("60,000");
    row("AAPL").fire("click");
    expect(field().value).toBe("6000");
  });

  it("is refused when not a positive number, with the field kept as typed", () => {
    const { el, field, totals, attempt } = planning();
    for (const wrong of ["abc", "0", "-5", ""]) {
      attempt("AAPL", wrong);
      expect(el.textContent).toContain(t("commodity.adjust.invalid"));
      expect(field().value).toBe(wrong);
      expect(focused(el)).toBe(field());
    }
    expect(totals()[0]).toBe("99,200 NTD");
    attempt("AAPL", "6000");
    expect(el.textContent).not.toContain(t("commodity.adjust.invalid"));
  });

  it("goes when what the holdings are valued in changes", () => {
    const { el, rows, attempt, value } = planning();
    attempt("AAPL", "6000");
    value("USD");
    expect(rows()).toContain("NTD");
    expect(el.all("hueke-holding-trial")).toEqual([]);
    value("NTD");
    expect(el.textContent).not.toContain(t("holdings.trying"));
  });

  it("stays when the ledger is loaded again, and is never saved", () => {
    const page = planning();
    const { el, tab, attempt } = page;
    attempt("AAPL", "6000");
    page.reload(ledger(TEXT));
    expect(el.textContent).toContain(t("holdings.trying"));
    expect(tab.save()).toEqual({ quote: "", view: "holdings", rule: "" });
  });
});

describe("a row", () => {
  it("opens and closes with the keyboard, and keeps the focus", () => {
    const { el, row } = planning();
    row("USD").focus();
    row("USD").fire("keydown", { key: "Enter" });
    expect(row("USD").getAttribute("aria-expanded")).toBe("true");
    expect(focused(el)).toBe(row("USD"));
    row("USD").fire("keydown", { key: " " });
    expect(el.all("hueke-holding-trial")).toEqual([]);
    expect(focused(el)).toBe(row("USD"));
  });
});

describe("what the holdings are valued in", () => {
  it("is chosen from the report commodity and those the ledger prices others in", () => {
    const { el, menus, tab, totals, value } = planning();
    el.one("hueke-menu-button").fire("click");
    expect(menus[0]?.map((m) => [m.title, m.checked])).toEqual([
      ["NTD", true],
      ["USD", false],
    ]);
    value("USD");
    expect(totals()[0]).toMatch(/USD$/);
    expect(tab.save()).toEqual({ quote: "USD", view: "holdings", rule: "" });
    value("NTD");
    expect(tab.save()).toEqual({ quote: "", view: "holdings", rule: "" });
  });

  it("comes back with the saved state, or is the report commodity when the ledger has no such", () => {
    const { tab, draw, totals } = planning();
    tab.restore(tab.parse({ quote: "USD" }));
    draw();
    expect(totals()[0]).toMatch(/USD$/);
    tab.restore(tab.parse({ quote: "EUR" }));
    draw();
    expect(totals()[0]).toBe("99,200 NTD");
    expect(tab.parse(undefined)).toEqual({ quote: "", view: "holdings", rule: "" });
    expect(tab.parse({ quote: 3 })).toEqual({ quote: "", view: "holdings", rule: "" });
  });
});
