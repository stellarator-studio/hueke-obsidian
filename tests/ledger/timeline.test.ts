import { describe, expect, it } from "vitest";
import { DECLARATIONS, ledger } from "../helpers";
import {
  atEndOfDay,
  byDate,
  feed,
  newestFirst,
  withoutZones,
  zoneName,
  zonesOf,
} from "../../srcs/ledger/timeline";

describe("atEndOfDay", () => {
  it("puts items at the end of their day, or on a day of their own in date order", () => {
    const days = byDate([
      { date: "2026-10-01T09:00", n: 1 },
      { date: "2026-10-03", n: 2 },
    ]);
    const merged = atEndOfDay(days, [
      { date: "2026-10-01", item: "a" },
      { date: "2026-10-02", item: "b" },
      { date: "2026-10-09", item: "c" },
    ]);
    expect(
      merged.map((d) => [d.date, d.items.map((x) => (typeof x === "string" ? x : x.n))]),
    ).toEqual([
      ["2026-10-01", [1, "a"]],
      ["2026-10-02", ["b"]],
      ["2026-10-03", [2]],
      ["2026-10-09", ["c"]],
    ]);
  });
});

describe("newestFirst", () => {
  it("reverses the days and the items within each day", () => {
    const days = byDate([
      { date: "2026-10-01T09:00", n: 1 },
      { date: "2026-10-01T18:30", n: 2 },
      { date: "2026-10-02T08:00", n: 3 },
      { date: "2026-10-02T12:00", n: 4 },
    ]);
    expect(newestFirst(days).map((d) => [d.date, d.items.map((x) => x.n)])).toEqual([
      ["2026-10-02", [4, 3]],
      ["2026-10-01", [2, 1]],
    ]);
  });
});

describe("zones", () => {
  it("lists the zones a time names other than the ledger's, each once, and names each by its last part", () => {
    expect(zonesOf("2026-10-01[Asia/Tokyo]..2026-10-05[Asia/Tokyo]", "Asia/Taipei")).toEqual([
      "Asia/Tokyo",
    ]);
    expect(zonesOf("2026-10-01T09:00", "Asia/Taipei")).toEqual([]);
    // A zone written in the text, the same as the ledger's, is not named.
    expect(zonesOf("2026-10-01T09:00[Asia/Taipei]", "Asia/Taipei")).toEqual([]);
    expect(withoutZones("2026-10-01[Asia/Tokyo]..2026-10-05[Asia/Tokyo]")).toBe(
      "2026-10-01..2026-10-05",
    );
    expect(zoneName("America/New_York")).toBe("New York");
    expect(zoneName("UTC")).toBe("UTC");
  });
});

describe("feed", () => {
  it("dates and times a transaction on the feed's axis, which its card shows", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-05T09:30=2026-09-30 * "Rent for September"
    Expenses:Food   1000 NTD
    Assets:Cash
`);
    const postings = hueke.transactions.flatMap((t) => t.postings);
    const on = (axis: "effective" | "accounting"): string[][] =>
      feed(hueke, postings, () => true, axis).map((x) =>
        x.kind === "transaction" ? [x.date, x.time.literal] : [],
      );
    expect(on("effective")).toEqual([["2026-10-05T09:30", "2026-10-05T09:30"]]);
    expect(on("accounting")).toEqual([["2026-09-30", "2026-09-30"]]);
  });
});
