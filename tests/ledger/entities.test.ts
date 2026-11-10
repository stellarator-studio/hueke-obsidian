import { describe, expect, it } from "vitest";
import { entitiesByUse, entityList } from "../../srcs/ledger/entities";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
entity NAT
    display-name "Natalie"

2026-10-11 * "Lunch" @NAT
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD

2026-10-15 * "NAT pays back"
    Bank:Checking                   400 NTD
    Assets:Receivable:lunch-1011   -400 NTD

2026-10-16 * "Taxi"
    Expenses:Transport    100 NTD @KEN
    Assets:Cash          -100 NTD
`);

describe("entities", () => {
  it("lists entities with their display names", () => {
    expect(entityList(hueke)).toEqual([
      { id: "KEN", name: "KEN" },
      { id: "NAT", name: "Natalie" },
    ]);
  });
});

describe("entitiesByUse", () => {
  it("orders entities by the transactions that name them, then by ID", () => {
    const used = ledger(`${DECLARATIONS}
entity ZOE
entity AMY

2026-10-11 * "Lunch" @NAT
    Expenses:Food     600 NTD
    Assets:Cash      -600 NTD

2026-10-12 * "Dinner" @NAT
    Expenses:Food     300 NTD
    Assets:Cash      -300 NTD

2026-10-16 * "Taxi"
    Expenses:Transport    100 NTD @KEN
    Assets:Cash          -100 NTD
`);
    expect(entitiesByUse(used).map((e) => [e.id, e.count])).toEqual([
      ["NAT", 2],
      ["KEN", 1],
      ["AMY", 0],
      ["ZOE", 0],
    ]);
  });
});

describe("entitiesByUse, counting what is written", () => {
  it("counts the transaction and each posting that names the entity itself", () => {
    const written = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch" @NAT
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD

2026-12-01 ! "Dinner" @AMY
    Expenses:Food     300 NTD
    Assets:Cash      -300 NTD
`);
    expect(entitiesByUse(written).map((e) => [e.id, e.count])).toEqual([
      ["NAT", 2],
      ["AMY", 1],
    ]);
  });
});

describe("counting entities written", () => {
  const marked = ledger(`${DECLARATIONS}
2026-10-01 * "Met for coffee" @NAT

2026-10-11 * "Lunch" @NAT
    Expenses:Food     300 NTD
    Assets:Cash

2026-11-02 * "Dinner" @NAT
    Expenses:Food     500 NTD
    Assets:Cash
`);

  it("counts a transaction with no postings", () => {
    expect(entitiesByUse(marked).find((e) => e.id === "NAT")?.count).toBe(3);
  });
});
