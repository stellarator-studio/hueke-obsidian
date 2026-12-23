import { describe, expect, it } from "vitest";
import { postingRows } from "../../srcs/ledger/rows";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Card lunch"
    Expenses:Food    120 NTD
    Liabilities:Card -120 NTD [2026-10-03]

2026-10-02T09:00[Asia/Tokyo] * "Breakfast in Tokyo"
    Expenses:Food    300 NTD
    Assets:Cash
`);
const tx = (description: string) => {
  const found = hueke.transactions.find((t) => t.description === description);
  if (!found) throw new Error(description);
  return found;
};

describe("postingRows", () => {
  it("dates each posting on the axis, with its transaction", () => {
    const lunch = tx("Card lunch");
    const rows = (axis: "effective" | "txn-effective") =>
      postingRows(hueke, lunch.postings, axis).map((r) => [r.posting.account, r.date]);
    expect(rows("effective")).toEqual([
      ["Expenses:Food", "2026-10-01"],
      ["Liabilities:Card", "2026-10-03"],
    ]);
    expect(rows("txn-effective")).toEqual([
      ["Expenses:Food", "2026-10-01"],
      ["Liabilities:Card", "2026-10-01"],
    ]);
    expect(postingRows(hueke, lunch.postings, "effective")[0]?.transaction).toBe(lunch);
  });

  it("writes a time in another zone than the ledger's with its zone", () => {
    const [row] = postingRows(hueke, tx("Breakfast in Tokyo").postings, "effective");
    expect(row?.date).toBe("2026-10-02T09:00[Asia/Tokyo]");
  });
});
