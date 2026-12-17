import { describe, expect, it } from "vitest";
import { compareTimes, postingRows } from "../../srcs/ledger/rows";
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

describe("compareTimes", () => {
  const time = (start: string, end = start) =>
    ({ start, end }) as Parameters<typeof compareTimes>[0];

  it("orders by the end first", () => {
    expect(compareTimes(time("2026-10-01T00:00Z"), time("2026-10-02T00:00Z"))).toBeLessThan(0);
    expect(compareTimes(time("2026-10-02T00:00Z"), time("2026-10-01T00:00Z"))).toBeGreaterThan(0);
  });

  it("at the same end, puts an interval before a point, and the shorter interval first", () => {
    const end = "2026-10-03T00:00Z";
    const point = time(end);
    const long = time("2026-10-01T00:00Z", end);
    const short = time("2026-10-02T00:00Z", end);
    expect(compareTimes(long, point)).toBeLessThan(0);
    expect(compareTimes(point, long)).toBeGreaterThan(0);
    expect(compareTimes(short, long)).toBeLessThan(0);
    expect(compareTimes(point, time(end))).toBe(0);
  });
});
