import { check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { balanceRecords } from "../../srcs/ledger/balance-records";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account Assets:Cash:Coins
entity NAT

2026-10-01 * "Lunch"
    Assets:Receivable:lunch    400 NTD @NAT
    Assets:Cash               -400 NTD

2026-11-30 balance Assets:Cash 0 NTD
2026-10-05 balance Assets:Cash -400 NTD
2026-10-20 balance Bank:Checking 10 NTD
2026-10-31 balance Bank:Checking 0 NTD
2026-10-06 balance Assets:Cash:Coins 0 NTD
2026-10-07 balance Assets:Receivable:lunch 400 NTD
`);

/** Each account, with the days of its Balances and of those with a problem. */
const at = (date: string) =>
  balanceRecords(hueke, check(hueke), date).map((r) => [
    r.account,
    r.all.map((a) => a.date),
    r.failed.map((a) => a.date),
  ]);

describe("balanceRecords", () => {
  it("has the accounts with a problem first, the latest problem first", () => {
    const all = at("2026-12-31");
    expect(all.slice(0, 2)).toEqual([
      ["Assets:Cash", ["2026-10-05", "2026-11-30"], ["2026-11-30"]],
      ["Bank:Checking", ["2026-10-20", "2026-10-31"], ["2026-10-20"]],
    ]);
    expect(all.slice(2).every(([, , failed]) => failed?.length === 0)).toBe(true);
  });

  it("counts a sub-account's apart, and an obligation's on its obligation account", () => {
    const fine = at("2026-12-31").slice(2);
    expect(fine).toHaveLength(2);
    expect(fine).toContainEqual(["Assets:Cash:Coins", ["2026-10-06"], []]);
    expect(fine).toContainEqual(["Assets:Receivable", ["2026-10-07"], []]);
  });

  it("has no problem in one that holds with a warning on its metadata", () => {
    const warned = ledger(`${DECLARATIONS}
metadata statement
    type date

2026-10-05 balance Assets:Cash 0 NTD ;; statement: soon
`);
    const [cash] = balanceRecords(warned, check(warned), "2026-12-31");
    expect(cash?.all[0]?.diagnostics.map((d) => d.code)).toEqual(["metadata.invalid-value"]);
    expect(cash?.failed).toEqual([]);
  });

  it("goes up to the date, with no account that has none by then", () => {
    expect(at("2026-10-05")).toEqual([["Assets:Cash", ["2026-10-05"], []]]);
    expect(at("2026-10-04")).toEqual([]);
  });
});
