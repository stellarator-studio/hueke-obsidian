import { describe, expect, it } from "vitest";
import type { HeaderSlots, PageContext } from "../../srcs/ui/views/context";
import { ReconcileTab } from "../../srcs/ui/views/reconcile/tab";
import { contextOf, DECLARATIONS, ledger, surface } from "../helpers";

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
function drawn(at: string) {
  const { el, html } = surface();
  const context = contextOf(ledger(TEXT));
  const tab = new ReconcileTab();
  tab.restore(tab.parse({ at }));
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
    tabs: () => el.one("below").tags("button"),
    names: () => el.all("hueke-tree-name").map((x) => x.textContent),
  };
}

describe("ReconcileTab", () => {
  it("has the obligations beside the accounts, as of the same date", () => {
    const { tab, el, tabs, names } = drawn("2026-10-31");
    expect(tabs().map((b) => b.textContent)).toEqual(["Accounts", "Obligations"]);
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
