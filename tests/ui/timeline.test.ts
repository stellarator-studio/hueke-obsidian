import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { presenter } from "../../srcs/ledger/display";
import { withPrice } from "../../srcs/ui/views/timeline";

const MAIN = `option timezone Asia/Taipei
account-root Shared shared
account Shared:trip
    source trip.hueke as tokyo
    self @ME
    map Expenses -> Expenses:Travel
    map Pay -> Liabilities:Card

2026-10-21 * "Ramen"
    Expenses:Food   1200 JPY @ 0.217 TWD
    Liabilities:Card
`;

const GROUP = `module shared "Tokyo"
    share @ME 1
    share @AMY 1
account-root Pay asset

2026-10-20 * %dinner "Dinner"
    Expenses:Food   7227 JPY @@ 1618 TWD
    Pay:Card       -1618 TWD @ME
`;

function ledgerOf(): Hueke {
  const hueke = new Hueke();
  hueke.load("main.hueke", parse("main.hueke", MAIN));
  hueke.load("trip.hueke", parse("trip.hueke", GROUP));
  hueke.init("main.hueke");
  return hueke;
}

describe("withPrice", () => {
  const hueke = ledgerOf();
  const show = presenter(hueke, {
    flipIncomeExpense: true,
    negative: "minus",
    hideAmounts: false,
    fractions: false,
    bigNumbers: "full",
  });
  const posting = (id: string, account: string) => {
    const p = hueke.transactions
      .find((t) => t.id === id)
      ?.postings.find((x) => x.account === account);
    if (!p) throw new Error(`no posting on ${account}`);
    return p;
  };

  it("writes a converted posting's price as Core's total, shared as the group ledger's share", () => {
    const food = posting("shared:tokyo:dinner", "Expenses:Travel:Food");
    expect(withPrice(food, show, true)).toEqual({ price: "@@ 809 TWD" });
    // Not converted: only what is written, and nothing is written in this ledger.
    expect(withPrice(food, show)).toEqual({});
  });

  it("keeps a written posting's price as written", () => {
    const ramen = posting("~1", "Expenses:Food");
    expect(withPrice(ramen, show, true)).toEqual({ price: "@ 0.217 TWD" });
  });
});
