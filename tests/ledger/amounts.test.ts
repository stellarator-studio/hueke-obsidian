import { describe, expect, it } from "vitest";
import { sumByCommodity } from "../../srcs/ledger/amounts";

describe("sumByCommodity", () => {
  it("adds exactly by commodity, in the order each commodity first comes", () => {
    const sums = sumByCommodity([
      { value: "0.1", commodity: "USD" },
      { value: "120", commodity: "NTD" },
      { value: "0.2", commodity: "USD" },
      { value: "-120", commodity: "NTD" },
    ]);
    expect([...sums]).toEqual([
      ["USD", "0.3"],
      ["NTD", "0"],
    ]);
  });

  it("gives nothing for nothing", () => {
    expect(sumByCommodity([]).size).toBe(0);
  });
});
