import { describe, expect, it } from "vitest";
import { assertions } from "../../srcs/ledger/assertions";
import { assertionCard } from "../../srcs/ui/views/feed";
import { contextOf, DECLARATIONS, ledger, surface } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
entity NAT

2026-10-01 * "Lunch"
    Assets:Receivable:lunch    400 NTD @NAT
    Assets:Cash               -400 NTD

2026-10-05 balance Assets:Cash -400 NTD
2026-10-06 balance Assets:Cash 0 NTD pad -> Expenses:Misc
2026-10-07 balance Assets:Receivable:lunch 400 NTD
2099-01-31 balance Assets:Cash 0 NTD
`);

/** Clicks the card of the Balance at a place in the ledger's; what it opened. */
function clicked(index: number, details = false) {
  const { el, html } = surface();
  const { c, opened, popups } = contextOf(hueke);
  const [a] = assertions(hueke, c.diagnostics, (b) => b === hueke.balances[index]);
  if (!a) throw new Error(`no Balance ${String(index)}`);
  assertionCard(c, html, a, details ? { details: true } : {});
  el.one("hueke-card").fire("click");
  return { opened, popups, padding: a.padding };
}

/** The link to an account's Balance records, scrolled to one. */
const records = (account: string, balance: number) => ({
  tab: "reconcile",
  view: "balances",
  account,
  balance,
});

describe("assertionCard", () => {
  it("opens its account's Balance records at it, with a pad's transaction or without", () => {
    expect(clicked(0)).toMatchObject({ opened: [records("Assets:Cash", 0)], popups: [] });
    const padded = clicked(1);
    expect(padded.padding).toBeDefined();
    expect(padded).toMatchObject({ opened: [records("Assets:Cash", 1)], popups: [] });
  });

  it("opens the obligation account's records from one on an obligation", () => {
    expect(clicked(2)).toMatchObject({ opened: [records("Assets:Receivable", 2)], popups: [] });
  });

  it("opens the records as of its day only when it is still to come", () => {
    expect(clicked(0).opened[0]).not.toHaveProperty("at");
    expect(clicked(3).opened).toEqual([{ ...records("Assets:Cash", 3), at: "2099-01-31" }]);
  });

  it("opens its details among the records", () => {
    expect(clicked(0, true)).toMatchObject({ opened: [], popups: [{ kind: "balance", index: 0 }] });
    expect(clicked(2, true)).toMatchObject({ opened: [], popups: [{ kind: "balance", index: 2 }] });
    const padded = clicked(1, true);
    expect(padded.opened).toEqual([]);
    expect(padded.popups).toEqual([{ kind: "transaction", id: padded.padding?.id }]);
  });
});
