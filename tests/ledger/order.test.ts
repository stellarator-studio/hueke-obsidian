import { describe, expect, it } from "vitest";
import { byFrequency, byUse, mostFrequent, writtenCounts } from "../../srcs/ledger/order";
import { DECLARATIONS, ledger } from "../helpers";

describe("byFrequency", () => {
  it("lists each text once, the most frequent first, ties by code point", () => {
    expect(byFrequency(["b", "a", "c", "b", "a", "b", "B"])).toEqual(["b", "a", "B", "c"]);
  });

  it("gives nothing for nothing", () => {
    expect(byFrequency([])).toEqual([]);
  });
});

describe("mostFrequent", () => {
  it("takes the most frequent text, the first by code point among equals", () => {
    expect(mostFrequent(["USD", "NTD", "USD", "NTD", "JPY"])).toBe("NTD");
    expect(mostFrequent([])).toBeUndefined();
  });
});

describe("byUse", () => {
  it("orders from the most used, then by key, without changing the input", () => {
    const items = [
      { name: "b", count: 1 },
      { name: "a", count: 1 },
      { name: "c", count: 3 },
    ];
    expect(byUse(items, (x) => x.name).map((x) => x.name)).toEqual(["c", "a", "b"]);
    expect(items.map((x) => x.name)).toEqual(["b", "a", "c"]);
  });
});

describe("writtenCounts", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Lunch" @amy @amy
    Expenses:Food    120 NTD @amy
    Assets:Cash

2026-10-02 * "Snack"
    Expenses:Food     30 NTD @amy
    Assets:Cash -30 NTD @bob

2026-10-25 balance Assets:Cash 500 NTD pad -> Expenses:Misc
`);

  it("counts a key once per transaction and once per posting that writes it", () => {
    const counts = writtenCounts(
      hueke,
      (tx) => tx.refs.map((r) => r.entity),
      (p) => p.refs.map((r) => r.entity),
    );
    // The lunch's header names amy twice, which counts once; its posting once more; the snack's
    // posting once.
    expect(counts.get("amy")).toBe(3);
    expect(counts.get("bob")).toBe(1);
  });

  it("leaves out what Core generates, such as a pad's transaction", () => {
    const counts = writtenCounts(
      hueke,
      () => [],
      (p) => [p.account],
    );
    expect(counts.get("Expenses:Misc")).toBeUndefined();
    expect(counts.get("Assets:Cash")).toBe(2);
  });
});
