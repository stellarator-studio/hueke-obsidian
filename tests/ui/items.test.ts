import { describe, expect, it } from "vitest";
import { commodityItems, listedCommodityItems } from "../../srcs/ui/items";
import { matches } from "../../srcs/ui/views/pickers/items";
import { ledger } from "../helpers";

describe("the lists of commodities", () => {
  const hueke = ledger(`option timezone Asia/Taipei
commodity NTD
    display-name New Taiwan dollar
    alias dollars suffix
commodity USD

2026-10-01 * "Lunch"
    Expenses:Food  120 NTD
    Assets:Cash
`);

  it("both find one by its code, display name or alias", () => {
    for (const items of [commodityItems(hueke), listedCommodityItems(hueke)])
      for (const typed of ["ntd", "taiwan", "dollars"])
        expect(items.filter((x) => matches(x, typed)).map((x) => x.id)).toEqual(["NTD"]);
  });

  it("list the display name beside the code", () => {
    const notes = listedCommodityItems(hueke).map((x) => [x.id, x.note]);
    expect(notes).toEqual([
      ["NTD", "New Taiwan dollar"],
      ["USD", undefined],
    ]);
  });
});
