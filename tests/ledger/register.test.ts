import { query } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { flatPostings, runningBalances } from "../../srcs/ledger/register";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-02 * "Savings"
    Bank:Checking:Savings    100 NTD
    Assets:Cash             -100 NTD

2026-10-01 * "Salary"
    Bank:Checking           1000 NTD
    Income:Salary          -1000 NTD

2026-10-03 * "Rent"
    Bank:Checking           -500 NTD
    Expenses:Rent            500 NTD
`);

describe("flatPostings", () => {
  it("lists the postings of an account and its sub-accounts in date order, not by account", () => {
    const postings = flatPostings(hueke, query(hueke).accounts("Bank"), false);
    expect(postings.map((p) => [p.account, p.amount.value])).toEqual([
      ["Bank:Checking", "1000"],
      ["Bank:Checking:Savings", "100"],
      ["Bank:Checking", "-500"],
    ]);
  });
});

describe("runningBalances", () => {
  it("starts a period from the balance before it", () => {
    const all = flatPostings(hueke, query(hueke).accounts("Bank"), false);
    const inPeriod = flatPostings(
      hueke,
      query(hueke).accounts("Bank").within("2026-10-02..2026-10-03"),
      false,
    );
    const running = runningBalances(all);
    expect(inPeriod.map((p) => running.get(p)?.value)).toEqual(["1100", "600"]);
  });

  it("starts from a balance given, in its commodity, such as a reconciliation's opening", () => {
    const inPeriod = flatPostings(
      hueke,
      query(hueke).accounts("Bank").within("2026-10-02..2026-10-03"),
      false,
    );
    const running = runningBalances(inPeriod, [{ value: "1000", commodity: "NTD" }]);
    expect(inPeriod.map((p) => running.get(p)?.value)).toEqual(["1100", "600"]);
  });

  it("keeps each commodity apart", () => {
    const mixed = ledger(`${DECLARATIONS}
2026-10-01 * "Two currencies"
    Bank:Checking      100 NTD
    Bank:Dollars        10 USD @@ 300 NTD
    Assets:Cash       -400 NTD
`);
    const postings = flatPostings(mixed, query(mixed).accounts("Bank"), false);
    expect([...runningBalances(postings).values()]).toEqual([
      { value: "100", commodity: "NTD" },
      { value: "10", commodity: "USD" },
    ]);
  });

  it("adds the postings in order on the axis", () => {
    const late = ledger(`${DECLARATIONS}
2026-10-05=2026-10-20 * "Booked late"
    Bank:Checking      100 NTD
    Assets:Cash       -100 NTD

2026-10-10 * "Booked on time"
    Bank:Checking       10 NTD
    Assets:Cash        -10 NTD
`);
    const all = flatPostings(late, query(late).accounts("Bank"), false, "accounting");
    const inPeriod = flatPostings(
      late,
      query(late).axis("accounting").accounts("Bank").within("2026-10-15..2026-10-31"),
      false,
      "accounting",
    );
    const running = runningBalances(all);
    expect(inPeriod.map((p) => running.get(p)?.value)).toEqual(["110"]);
  });
});
