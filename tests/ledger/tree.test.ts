import { balance } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { buildTree, onlyCommodity, accountType, type TreeNode } from "../../srcs/ledger/tree";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account Bank:Checking
    primary NTD

2026-10-01 * "Opening"
    Bank:Checking           5000 NTD
    Bank:Checking:Savings   2000 NTD
    Assets:Cash              300 NTD
    Equity:Opening         -7300 NTD
`);

const shape = (nodes: readonly TreeNode[]): unknown[] =>
  nodes.map((n) => [
    n.name,
    n.total.map((a) => a.value),
    n.own.map((a) => a.value),
    shape(n.children),
  ]);

describe("buildTree", () => {
  it("nests accounts and merges a parent's subtotal with its own postings", () => {
    const tree = buildTree(balance(hueke));
    expect(shape(tree)).toEqual([
      ["Assets", ["300"], [], [["Cash", ["300"], ["300"], []]]],
      [
        "Bank",
        ["7000"],
        [],
        [["Checking", ["7000"], ["5000"], [["Savings", ["2000"], ["2000"], []]]]],
      ],
      ["Equity", ["-7300"], [], [["Opening", ["-7300"], ["-7300"], []]]],
    ]);
  });

  it("keeps one commodity, leaving out accounts without it", () => {
    const tree = buildTree(
      balance(
        ledger(`${DECLARATIONS}
2026-10-01 * "Opening"
    Assets:Cash        300 NTD
    Assets:Wallet       20 USD
    Equity:Opening    -300 NTD
    Equity:Opening     -20 USD
`),
      ),
    );
    expect(shape(onlyCommodity(tree, ["USD"]))).toEqual([
      ["Assets", ["20"], [], [["Wallet", ["20"], ["20"], []]]],
      ["Equity", ["-20"], [], [["Opening", ["-20"], ["-20"], []]]],
    ]);
  });
});

describe("accountType", () => {
  it("gives the type of the root an account is under", () => {
    expect(accountType(hueke, "Bank:Checking:Savings")).toBe("asset");
    expect(accountType(hueke, "Equity:Opening")).toBe("equity");
    expect(accountType(hueke, "Nowhere:Else")).toBeUndefined();
  });
});
