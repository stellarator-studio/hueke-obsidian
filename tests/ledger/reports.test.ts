import { describe, expect, it } from "vitest";
import { NO_FILTERS } from "../../srcs/ledger/filters";
import { newReport, reportsFrom, runReport } from "../../srcs/ledger/reports";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch" @NAT
    Expenses:Food      600 NTD
    Assets:Cash       -600 NTD

2026-10-20 * "Dinner" @AMY
    Expenses:Food      400 NTD
    Assets:Cash       -400 NTD

2026-11-02 * "Taxi" @NAT
    Expenses:Transport    200 NTD
    Assets:Cash          -200 NTD
`);

const report = { ...newReport("r1", "Spending"), accounts: "Expenses" };

describe("runReport", () => {
  it("sums by the group keys", () => {
    const result = runReport(hueke, { ...report, groupBy: ["month", "account"] });
    expect(result.keys).toEqual(["month", "account"]);
    expect(result.rows.map((r) => [r.key, r.amounts.map((a) => a.value)])).toEqual([
      [["2026-10", "Expenses:Food"], ["1000"]],
      [["2026-11", "Expenses:Transport"], ["200"]],
    ]);
  });

  it("counts transactions, with the filters", () => {
    const result = runReport(hueke, {
      ...report,
      groupBy: ["entity"],
      measure: "count",
      filters: { ...NO_FILTERS, period: "2026-10" },
    });
    expect(result.rows.map((r) => [r.key, r.count])).toEqual([
      [["AMY"], 1],
      [["NAT"], 1],
    ]);
  });

  it("gives one total without group keys", () => {
    const result = runReport(hueke, { ...report, groupBy: [] });
    expect(result.rows.map((r) => r.amounts)).toEqual([[{ value: "1200", commodity: "NTD" }]]);
  });
});

describe("reportsFrom", () => {
  it("keeps well-formed definitions and drops unknown group keys", () => {
    expect(
      reportsFrom([
        { id: "a", name: "A", groupBy: ["month", "colour", "meta:place"], measure: "count" },
        { name: "no id" },
        "junk",
      ]),
    ).toEqual([{ ...newReport("a", "A"), groupBy: ["month", "meta:place"], measure: "count" }]);
    expect(reportsFrom(undefined)).toEqual([]);
  });
});
