import { describe, expect, it } from "vitest";
import {
  obligationRows,
  obligationSettled,
  obligationsByEntity,
} from "../../srcs/ledger/obligations";
import { runReport, newReport } from "../../srcs/ledger/reports";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account Liabilities:Payable
    obligation payable

2026-10-11 * "Lunch"
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD

2026-10-12 * "Taxi"
    Expenses:Transport              300 NTD
    Assets:Receivable:taxi-1012     300 NTD @AMY
    Assets:Cash                    -600 NTD

2026-10-13 * "Dinner"
    Expenses:Food                   500 NTD
    Liabilities:Payable:dinner-1013  -500 NTD @BOB

2026-10-20 * "NAT pays back"
    Assets:Cash                     400 NTD
    Assets:Receivable:lunch-1011   -400 NTD
`);

const accounts = (c: Partial<Parameters<typeof obligationRows>[1]>): string[] =>
  obligationRows(hueke, { accounts: [], entities: [], at: "", all: false, ...c }).map(
    (r) => r.account,
  );

describe("obligationRows", () => {
  it("lists every open obligation without conditions", () => {
    expect(accounts({})).toEqual([
      "Assets:Receivable:taxi-1012",
      "Liabilities:Payable:dinner-1013",
    ]);
  });

  it("lists the obligations of any of several entities, in Core's order", () => {
    expect(accounts({ entities: ["BOB", "AMY"] })).toEqual([
      "Assets:Receivable:taxi-1012",
      "Liabilities:Payable:dinner-1013",
    ]);
    expect(accounts({ entities: ["BOB"] })).toEqual(["Liabilities:Payable:dinner-1013"]);
  });

  it("narrows by accounts, and counts up to a date", () => {
    expect(accounts({ accounts: ["Assets:Receivable"] })).toEqual(["Assets:Receivable:taxi-1012"]);
    expect(accounts({ at: "2026-10-15", entities: ["NAT"] })).toEqual([
      "Assets:Receivable:lunch-1011",
    ]);
    expect(accounts({ all: true, entities: ["NAT"] })).toEqual(["Assets:Receivable:lunch-1011"]);
  });
});

describe("obligationsByEntity", () => {
  const shared = ledger(`${DECLARATIONS}
account Liabilities:Payable
    obligation payable

2026-10-11 * "Lunch for two"
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    200 NTD @NAT
    Assets:Receivable:lunch-1011    200 NTD @AMY
    Assets:Cash                   -1000 NTD

2026-10-13 * "Dinner"
    Expenses:Food                   500 NTD
    Liabilities:Payable:dinner-1013  -500 NTD @NAT
`);
  const rows = obligationRows(shared, { accounts: [], entities: [], at: "", all: false });

  it("puts an obligation with several entities in each of their groups, with its postings", () => {
    const groups = obligationsByEntity(shared, rows);
    expect(groups.map((g) => [g.entity, g.postings.length, g.total])).toEqual([
      ["NAT", 3, [{ value: "-100", commodity: "NTD" }]],
      ["AMY", 2, [{ value: "400", commodity: "NTD" }]],
    ]);
  });

  it("puts the group with the most recent posting first, its postings newest first", () => {
    const groups = obligationsByEntity(shared, rows);
    expect(groups.map((g) => [g.entity, g.rows.map((r) => r.transaction.description)])).toEqual([
      ["NAT", ["Dinner", "Lunch for two", "Lunch for two"]],
      ["AMY", ["Lunch for two", "Lunch for two"]],
    ]);
  });

  it("has a row for each obligation, the newest first, with what it is about and what is left", () => {
    const [nat] = obligationsByEntity(
      hueke,
      obligationRows(hueke, {
        accounts: [],
        entities: ["NAT"],
        at: "",
        all: true,
      }),
      ["NAT"],
    );
    expect(
      nat?.obligations.map((o) => [o.account, o.first.transaction.description, o.settled]),
    ).toEqual([["Assets:Receivable:lunch-1011", "Lunch", true]]);
    const [both] = obligationsByEntity(shared, rows, ["NAT"]);
    expect(
      both?.obligations.map((o) => [
        o.first.transaction.description,
        o.settled,
        o.remaining.map((a) => a.value),
      ]),
    ).toEqual([
      ["Dinner", false, ["-500"]],
      ["Lunch for two", false, ["400"]],
    ]);
  });

  it("keeps only the entities asked for", () => {
    expect(obligationsByEntity(shared, rows, ["AMY"]).map((g) => g.entity)).toEqual(["AMY"]);
  });
});

describe("obligationSettled", () => {
  it("tells each obligation settled or not, over all its postings", () => {
    expect(Object.fromEntries(obligationSettled(hueke))).toEqual({
      "Assets:Receivable:lunch-1011": true,
      "Assets:Receivable:taxi-1012": false,
      "Liabilities:Payable:dinner-1013": false,
    });
  });
});

describe("a report by account", () => {
  const byAccount = { ...newReport("r", "By account"), groupBy: ["account"] };

  it("goes no deeper than an obligation account", () => {
    const rows = runReport(hueke, byAccount).rows.map((r) => [
      r.key[0],
      r.amounts.map((a) => a.value),
    ]);
    expect(rows).toContainEqual(["Assets:Receivable", ["300"]]);
    expect(rows).toContainEqual(["Liabilities:Payable", ["-500"]]);
    expect(rows.map(([k]) => k).filter((k) => String(k).includes("-10"))).toEqual([]);
  });

  it("counts each transaction once under an obligation account", () => {
    const rows = runReport(hueke, { ...byAccount, measure: "count" }).rows;
    expect(rows.find((r) => r.key[0] === "Assets:Receivable")?.count).toBe(3);
  });

  it("keeps the other keys under an obligation account", () => {
    const rows = runReport(hueke, { ...byAccount, groupBy: ["account", "entity"] }).rows.filter(
      (r) => r.key[0] === "Assets:Receivable",
    );
    expect(rows.map((r) => [r.key, r.amounts.map((a) => a.value)])).toContainEqual([
      ["Assets:Receivable", "AMY"],
      ["300"],
    ]);
  });
});
