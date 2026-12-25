import { describe, expect, it } from "vitest";
import { postingRows } from "../../srcs/ledger/rows";
import { headlineFigure, postingCard } from "../../srcs/ui/views/feed";
import { groupTable } from "../../srcs/ui/views/query/members";
import { drawFigure } from "../../srcs/ui/views/timeline";
import { contextOf, DECLARATIONS, ledger, ledgerOf, surface, transactionOf } from "../helpers";
import type { FakeElement } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Lunch"
    Expenses:Food    400 NTD
    Assets:Cash     -400 NTD

2026-10-02 * "Refund"
    Assets:Cash      120 NTD
    Expenses:Food   -120 NTD

2026-10-03 * "Withdrawal"
    Assets:Cash     1000 NTD
    Bank:Checking  -1000 NTD

2026-10-04 * "Traveled"
    Assets:Cash       30 USD
    Assets:Cash     -900 NTD
    Expenses:Food    900 NTD
    Expenses:Food    -30 USD
`);

/** The elements in the color of a rise, as they read. */
const risen = (el: FakeElement): string[] =>
  el.all("hueke-tone-positive").map((x) => x.textContent);

describe("a figure in the colors of a rise and a fall", () => {
  const headline = (description: string, hideAmounts = false): FakeElement => {
    const { el, html } = surface();
    const { c } = contextOf(hueke, { settings: { hideAmounts } });
    const figure = headlineFigure(c, transactionOf(hueke, description));
    if (!figure) throw new Error(`no figure for ${description}`);
    drawFigure(html, figure);
    return el;
  };

  it("has a plus sign on a transaction's headline when money came in", () => {
    expect(headline("Refund").textContent).toBe("+120 NTD");
    expect(risen(headline("Refund"))).toEqual(["+120 NTD"]);
    expect(headline("Lunch").textContent).toBe("-400 NTD");
  });

  it("has none on a move between one's own funds, nor with amounts hidden", () => {
    expect(headline("Withdrawal").textContent).toBe("1,000 NTD");
    expect(risen(headline("Withdrawal"))).toEqual([]);
    expect(headline("Refund", true).textContent).toBe("**** NTD");
  });

  it("goes by each commodity's own sign", () => {
    expect(risen(headline("Traveled"))).toEqual(["+30.00 USD"]);
    expect(headline("Traveled").textContent).toContain("-900 NTD");
  });

  it("has a plus sign on a posting's card as its account shows it", () => {
    const { c } = contextOf(hueke);
    const read = (description: string): string[] => {
      const { el, html } = surface();
      const tx = transactionOf(hueke, description);
      for (const r of postingRows(hueke, tx.postings, "effective")) postingCard(c, html, r, {});
      return risen(el);
    };
    expect(read("Refund")).toEqual(["+120 NTD", "+120 NTD"]);
    expect(read("Lunch")).toEqual([]);
  });

  it("has a plus sign on what a member of a group is owed, in each row and in all", () => {
    const trip = ledgerOf({
      "main.hueke": `option timezone Asia/Taipei
account-root Shared shared
account Shared:trip
    source trip.hueke as tokyo
    self @ME
    map Expenses -> Expenses:Travel
    map Pay -> Assets:Cash
`,
      "trip.hueke": `module shared "Tokyo"
    share @ME 1
    share @AMY 1
account-root Pay asset

2026-10-20 * "Dinner"
    Expenses:Food   1000 NTD
    Pay:Card       -1000 NTD @ME
`,
    });
    const { el, html } = surface();
    groupTable(contextOf(trip).c, html, "shared:tokyo");
    expect(risen(el)).toEqual(["+500", "+500"]);
  });
});
