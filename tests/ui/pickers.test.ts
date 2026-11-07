import { describe, expect, it } from "vitest";
import { countedItems } from "../../srcs/ui/views/pickers/items";

describe("countedItems", () => {
  const entries = [
    { id: "a", all: 5, passed: 1 },
    { id: "b", all: 2, passed: 2 },
    { id: "c", all: 3, passed: 1 },
  ];
  const item = (e: (typeof entries)[number]): { id: string; label: string } => ({
    id: e.id,
    label: e.id,
  });

  it("keeps the entries' order with only how often each is used", () => {
    expect(countedItems(entries, item, (e) => e.all).map((i) => [i.id, i.count])).toEqual([
      ["a", 5],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("with conditions, ranks by how many pass, then how many in all", () => {
    expect(
      countedItems(
        entries,
        item,
        (e) => e.all,
        (e) => e.passed,
      ).map((i) => [i.id, i.count]),
    ).toEqual([
      ["b", [2, 2]],
      ["a", [1, 5]],
      ["c", [1, 3]],
    ]);
  });
});
