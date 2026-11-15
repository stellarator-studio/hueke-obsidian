import { check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  assertionDifference,
  assertions,
  balanceTime,
  isPadTransaction,
} from "../../srcs/ledger/assertions";
import { NO_FILTERS } from "../../srcs/ledger/filters";
import { DECLARATIONS, ledger } from "../helpers";

const padded = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch"
    Expenses:Food     300 NTD
    Bank:Checking    -300 NTD

2026-10-25 balance Bank:Checking 0 NTD pad -> Expenses:ReconcileDiff
2026-10-25 balance Assets:Cash 0 NTD pad -> Expenses:ReconcileDiff
2026-10-31 balance Bank:Checking 0 NTD
2026-11-05 balance Bank:Checking 100 NTD
`);

describe("assertions", () => {
  const all = assertions(padded, check(padded), () => true);

  it("finds the transaction a pad generated, and only for the pad that generated one", () => {
    expect(
      all.map((a) => [a.balance.account, a.date, a.padding?.postings[0]?.amount.value]),
    ).toEqual([
      ["Bank:Checking", "2026-10-25", "300"],
      // Nothing to pad on the cash: it is already 0.
      ["Assets:Cash", "2026-10-25", undefined],
      ["Bank:Checking", "2026-10-31", undefined],
      ["Bank:Checking", "2026-11-05", undefined],
    ]);
    const generated = padded.transactions.filter(isPadTransaction);
    expect(generated).toHaveLength(1);
    const [tx] = generated;
    expect(all[0]?.padding).toBe(tx);
  });

  it("gives each Balance what Core reported at its place", () => {
    expect(all.map((a) => a.diagnostics.map((d) => d.code))).toEqual([
      [],
      [],
      [],
      ["balance.mismatch"],
    ]);
  });

  it("keeps the Balances asked for", () => {
    expect(assertions(padded, [], (b) => b.account === "Assets:Cash").map((a) => a.date)).toEqual([
      "2026-10-25",
    ]);
  });
});

describe("assertionDifference", () => {
  it("is the padding, zero when the Balance holds, else recorded minus asserted", () => {
    const all = assertions(padded, check(padded), () => true);
    expect(all.map((a) => assertionDifference(padded, a))).toEqual([
      { value: "300", commodity: "NTD" },
      { value: "0", commodity: "NTD" },
      { value: "0", commodity: "NTD" },
      { value: "-100", commodity: "NTD" },
    ]);
  });

  it("counts only the entity a Balance is limited to", () => {
    const shared = ledger(`${DECLARATIONS}
2026-10-11 * "Rent" @acme
    Bank:Checking     1000 NTD
    Income:Salary    -1000 NTD

2026-10-12 * "Gift"
    Bank:Checking      500 NTD
    Income:Salary     -500 NTD

2026-10-31 balance Bank:Checking @acme 1200 NTD
`);
    const [a] = assertions(shared, check(shared), () => true);
    expect(a && assertionDifference(shared, a)).toEqual({ value: "-200", commodity: "NTD" });
  });

  it("adds the padding written to what is recorded, as Core reports a failing pad", () => {
    const written = ledger(`${DECLARATIONS}
2026-10-11 * "Salary"
    Bank:Checking     1000 NTD
    Income:Salary    -1000 NTD

2026-10-31 balance Bank:Checking 1500 NTD pad 400 NTD -> Expenses:ReconcileDiff
`);
    const [a] = assertions(written, check(written), () => true);
    expect(a?.diagnostics.map((d) => d.code)).toEqual(["balance.mismatch"]);
    expect(a && assertionDifference(written, a)).toEqual({ value: "-100", commodity: "NTD" });
  });

  it("counts every posting on an obligation, which an entity never narrows", () => {
    const lent = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch for two" @alice
    Assets:Receivable:lunch-1011     300 NTD
    Bank:Checking                   -300 NTD

2026-10-20 * "Repaid in part" @bob
    Assets:Receivable:lunch-1011    -100 NTD
    Bank:Checking                    100 NTD

2026-10-31 balance Assets:Receivable:lunch-1011 @alice 0 NTD pad -150 NTD -> Expenses:ReconcileDiff
`);
    const [a] = assertions(lent, check(lent), () => true);
    expect(a?.diagnostics.map((d) => d.code)).toEqual(["balance.mismatch"]);
    // 300 - 100 recorded, -150 written: off by 50 NTD.
    expect(a && assertionDifference(lent, a)).toEqual({ value: "50", commodity: "NTD" });
  });
});

describe("isPadTransaction", () => {
  it("tells a transaction written in the ledger from one a pad generated", () => {
    expect(padded.transactions.map(isPadTransaction)).toEqual([false, true]);
  });
});

describe("balanceTime", () => {
  it("holds for every date without a time, and up to a day as of which", () => {
    expect(balanceTime(padded, NO_FILTERS)("2030-01-01")).toBe(true);
    const until = balanceTime(padded, { ...NO_FILTERS, at: "2026-10-31" });
    expect([until("2026-10-31"), until("2026-11-01")]).toEqual([true, false]);
  });

  it("holds within the days of the postings a period matches", () => {
    const october = balanceTime(padded, { ...NO_FILTERS, period: "2026-10" });
    expect([october("2026-10-11"), october("2026-10-25"), october("2026-11-05")]).toEqual([
      true,
      true,
      false,
    ]);
  });
});
