import { describe, expect, it, vi } from "vitest";
import type { HeaderSlots, PageContext } from "../../srcs/ui/views/context";
import { ReconcileTab } from "../../srcs/ui/views/reconcile/tab";
import { contextOf, DECLARATIONS, ledger, surface, type FakeElement } from "../helpers";

const TEXT = `${DECLARATIONS}
entity NAT
entity KEN

2026-10-01 * "Lunch"
    Assets:Receivable:lunch    400 NTD @NAT
    Assets:Cash               -400 NTD

2026-11-03 * "Book"
    Assets:Receivable:book     300 NTD @KEN
    Assets:Cash               -300 NTD
`;

/** The tab drawn on a ledger, as of `at`, drawn again whenever it asks to be. */
function drawn(at: string, text = TEXT, state: Record<string, unknown> = {}) {
  const { el, html } = surface();
  const context = contextOf(ledger(text));
  const tab = new ReconcileTab();
  tab.restore(tab.parse({ at, ...state }));
  const draw = (): void => {
    html.textContent = "";
    const slot = (cls: string): HTMLElement => {
      const part = html.ownerDocument.createElement("div");
      part.className = cls;
      html.append(part);
      return part;
    };
    const slots: HeaderSlots = {
      left: slot("left"),
      title: slot("title"),
      right: slot("right"),
      below: slot("below"),
      filters: slot("filters"),
    };
    tab.header(c, slots);
    tab.render(c, slot("body"));
  };
  const c: PageContext = {
    ...context.c,
    navigate: (change) => {
      change();
      draw();
    },
  };
  context.redrawWith(draw);
  draw();
  return {
    tab,
    el,
    popups: context.popups,
    tabs: () => el.one("below").tags("button"),
    names: () => el.all("hueke-tree-name").map((x) => x.textContent),
  };
}

describe("ReconcileTab", () => {
  it("has the obligations beside the accounts, as of the same date", () => {
    const { tab, el, tabs, names } = drawn("2026-10-31");
    expect(tabs().map((b) => b.textContent)).toEqual([
      "Accounts",
      "Obligations",
      "Balance records",
    ]);
    expect(el.all("hueke-reconcile-account")).not.toEqual([]);
    expect(tab.conditions).toBeUndefined();
    tabs()[1]?.fire("click");
    expect(tab.save()).toMatchObject({ view: "obligations", account: "", at: "2026-10-31" });
    expect(el.all("hueke-reconcile-account")).toEqual([]);
    // The book was lent later.
    expect(names()).toEqual(["NAT"]);
    expect(tab.conditions?.offered).toEqual(["accounts", "who", "all", "names"]);
  });

  it("lists every obligation begun by the date, and none before the first", () => {
    const later = drawn("2026-11-30");
    later.tabs()[1]?.fire("click");
    expect(later.names()).toEqual(["KEN", "NAT"]);
    const before = drawn("2026-09-30");
    before.tabs()[1]?.fire("click");
    expect(before.el.one("body").one("hueke-empty").textContent).toBe("No open obligations.");
  });

  it("has no views on an account", () => {
    const { tab } = drawn("");
    const saved = tab.parse({ account: "Assets:Cash", view: "obligations" });
    expect(saved).toMatchObject({ account: "Assets:Cash", view: "accounts" });
  });
});

const BALANCES = `${TEXT}
2026-10-05 balance Assets:Cash -400 NTD
2026-10-31 balance Assets:Cash -350 NTD
2026-11-30 balance Assets:Cash -700 NTD
2026-10-31 balance Bank:Checking 0 NTD
`;

describe("the Balance records", () => {
  const AT = "2026-11-30";
  const accounts = (el: FakeElement): string[] =>
    el.all("hueke-reconcile-name").map((x) => x.textContent);
  /** The places of the Balances whose cards are drawn, in the order drawn. */
  const cards = (el: FakeElement): (string | undefined)[] =>
    el.all("hueke-assertion").map((x) => x.dataset.balance);

  it("lists the accounts with a problem, and folded, those with none", () => {
    const { tab, el, tabs } = drawn(AT, BALANCES);
    tabs()[2]?.fire("click");
    expect(tab.save()).toMatchObject({ view: "balances", account: "", at: AT });
    expect(tab.order).toBeUndefined();
    expect(tab.conditions).toBeUndefined();
    expect(accounts(el.one("hueke-section"))).toEqual(["Assets:Cash"]);
    const row = el.one("hueke-section").one("hueke-reconcile-account").textContent;
    expect(row).toContain("1 do not hold · Balances: 3 · last on 2026-11-30");
    expect(row).toContain("2026-10-31 Difference");
    const fold = el.one("hueke-reconcile-group");
    expect(fold.open).toBe(false);
    expect(accounts(fold)).toEqual(["Bank:Checking"]);
  });

  it("says so when none has a problem, and when there are no Balances", () => {
    const fine = drawn("2026-10-05", BALANCES, { view: "balances" });
    expect(fine.el.one("body").one("hueke-empty").textContent).toBe(
      "Every Balance assertion holds.",
    );
    expect(accounts(fine.el.one("hueke-reconcile-group"))).toEqual(["Assets:Cash"]);
    const none = drawn("2026-10-04", BALANCES, { view: "balances" });
    expect(none.el.one("body").one("hueke-empty").textContent).toBe(
      "No Balance assertions by this date.",
    );
    expect(none.el.all("hueke-reconcile-group")).toEqual([]);
  });

  it("opens all the Balances of an account, the newest first, each with its details", () => {
    const { tab, el, tabs, popups } = drawn(AT, BALANCES, { view: "balances" });
    el.one("hueke-reconcile-account").fire("click");
    expect(tab.save()).toMatchObject({ view: "balances", account: "Assets:Cash", at: AT });
    expect(tabs().map((b) => b.textContent)).not.toContain("Balance records");
    const newest = cards(el);
    expect(newest).toHaveLength(3);
    expect(el.all("hueke-timeline-date").map((x) => x.textContent)).toEqual([
      "2026-11-30",
      "2026-10-31",
      "2026-10-05",
    ]);
    el.all("hueke-card")[0]?.fire("click");
    expect(popups).toEqual([{ kind: "balance", index: Number(newest[0]) }]);
    expect(tab.order?.get()).toBe("desc");
    const oldest = drawn(AT, BALANCES, {
      view: "balances",
      account: "Assets:Cash",
      balances: { order: "asc" },
    });
    expect(cards(oldest.el)).toEqual([...newest].reverse());
  });

  it("draws the days down to the Balance a link gives, once", async () => {
    // More days than are drawn at first.
    const days = Array.from({ length: 200 }, (_, i) =>
      new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    );
    const many = `${TEXT}\n${days.map((d) => `${d} balance Bank:Checking 0 NTD`).join("\n")}\n`;
    const state = { view: "balances", account: "Bank:Checking" };
    expect(cards(drawn(AT, many, state).el)).not.toContain("0");
    const { tab, el } = drawn(AT, many, { ...state, focus: 0 });
    expect(cards(el)).toContain("0");
    await vi.waitFor(() => {
      expect(tab.save().focus).toBeNull();
    });
    // One no longer there is dropped too.
    const gone = drawn(AT, many, { ...state, focus: 999 });
    expect(gone.tab.save().focus).toBeNull();
  });
});
