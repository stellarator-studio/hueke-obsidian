import { check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { assertions, balanceTime, isPadTransaction } from "../../srcs/ledger/assertions";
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
