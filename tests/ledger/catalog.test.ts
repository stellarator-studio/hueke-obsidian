import { describe, expect, it } from "vitest";
import { Hueke, parse } from "@hueke/hueke";
import {
  accountsWithoutObligations,
  catalog,
  type AccountNode,
  type CommodityNode,
} from "../../srcs/ledger/catalog";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
commodity CAMERA
    item

account Bank:Checking
    display-name Main checking account

entity NAT
    display-name "Natalie"

2026-10-11 * %lunch-1011 "Lunch" @NAT #claim
    Expenses:Food:Lunch     600 NTD
    Assets:Cash            -600 NTD

2026-10-18 * "Flight" ^tokyo-trip #travel
    Expenses:Transport     12000 NTD
    Bank:Checking         -12000 NTD

2026-10-20 * "Lunch refund" #refund:lunch-1011
    Assets:Cash             200 NTD
    Spending:Food          -200 NTD

2026-10-19 * "Camera"
    Assets:Gear             1 CAMERA {{30000 NTD}}
    Bank:Checking      -30000 NTD
`);

/** Each account with its depth, in tree order. */
function outline(nodes: readonly AccountNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [
    `${"  ".repeat(depth)}${n.written ?? n.label}`,
    ...outline(n.children, depth + 1),
  ]);
}

describe("catalog", () => {
  const c = catalog(hueke);

  it("nests the accounts by name, with parents that exist only through their children", () => {
    expect(outline(c.accounts)).toEqual([
      "Assets",
      "  Cash",
      "  Gear",
      "  Receivable",
      "Expenses",
      "  Food",
      "    Lunch",
      "  Transport",
      "Bank",
      "  Checking",
      "Spending",
      "  Food",
    ]);
  });

  it("gives an account its root's type and its display name", () => {
    const bank = c.accounts.find((n) => n.account === "Bank");
    expect(bank?.type).toBe("asset");
    expect(bank?.children[0]).toMatchObject({
      label: "Main checking account",
      written: "Checking",
      title: "Bank:Checking · Main checking account",
    });
    expect(bank).toMatchObject({ label: "Bank", title: "Bank" });
    expect(bank).not.toHaveProperty("written");
    // A root the ledger does not know comes after the known ones, with no type.
    expect(c.accounts.find((n) => n.account === "Spending")).not.toHaveProperty("type");
  });

  it("lists entities with their display names", () => {
    expect(c.entities).toEqual([{ id: "NAT", name: "Natalie" }]);
  });

  it("lists commodities and marks items", () => {
    expect(c.commodities).toEqual([
      { id: "NTD", item: false, aliases: [] },
      { id: "USD", item: false, aliases: [] },
      { id: "CAMERA", item: true, aliases: [] },
    ]);
  });
});

describe("accountsWithoutObligations", () => {
  it("keeps an obligation account but not the obligations under it", () => {
    const owed = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD
`);
    expect(outline(catalog(owed).accounts)).toContain("    lunch-1011");
    expect(outline(accountsWithoutObligations(owed))).toEqual([
      "Assets",
      "  Cash",
      "  Receivable",
      "Expenses",
      "  Food",
    ]);
  });
});

describe("catalog metadata", () => {
  it("lists the metadata keys written, with how often, transactions and postings each once", () => {
    const meta = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    ;; place: Taipei
    Expenses:Food     300 NTD
        ;; receipt: R-1
    Assets:Cash

2026-10-12 * "Dinner"
    ;; place: Tainan
    Expenses:Food     500 NTD
    Assets:Cash
`);
    expect(catalog(meta).metadata).toEqual([
      { key: "place", count: 2 },
      { key: "receipt", count: 1 },
    ]);
  });

  it("counts what a group ledger writes on the transactions it converts", () => {
    const hueke = new Hueke();
    const files = {
      "main.hueke": `account-root Shared shared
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
    ;; place: Shinjuku
    Expenses:Food   1000 TWD
        ;; memo: ramen
    Pay:Card       -1000 TWD @ME
`,
    };
    for (const [path, text] of Object.entries(files)) hueke.load(path, parse(path, text));
    hueke.init("main.hueke");
    expect(catalog(hueke).metadata).toEqual([
      { key: "memo", count: 1 },
      { key: "place", count: 1 },
    ]);
  });
});

describe("catalog of commodities", () => {
  const c = catalog(
    ledger(`${DECLARATIONS}
commodity TWSE:0050
    display-name "Yuanta Taiwan 50"
    alias shares suffix
commodity CAMERA
    item

2026-10-12 * "Shares"
    Assets:Broker     10 TWSE:0050
    Equity:Opening   -10 TWSE:0050

2026-10-13 * "More shares"
    Assets:Broker      5 TWSE:2330
    Equity:Opening    -5 TWSE:2330
`),
  );

  /** Each code with its depth, in tree order, marking those that are not commodities. */
  function codes(nodes: readonly CommodityNode[], depth = 0): string[] {
    return nodes.flatMap((n) => [
      `${"  ".repeat(depth)}${n.written ?? n.label}${n.commodity ? "" : " (none)"}`,
      ...codes(n.children, depth + 1),
    ]);
  }

  it("nests the codes by segment, with codes that are only above others", () => {
    expect(codes(c.commodityTree)).toEqual([
      "CAMERA",
      "NTD",
      "TWSE (none)",
      "  0050",
      "  2330",
      "USD",
    ]);
  });

  it("gives each commodity its display name, its aliases and whether it is an item", () => {
    const twse = c.commodityTree.find((n) => n.id === "TWSE");
    expect(twse?.children[0]?.commodity).toEqual({
      id: "TWSE:0050",
      item: false,
      aliases: ["shares"],
      displayName: "Yuanta Taiwan 50",
    });
    expect(c.commodityTree.find((n) => n.id === "CAMERA")?.commodity).toEqual({
      id: "CAMERA",
      item: true,
      aliases: [],
    });
  });
});
