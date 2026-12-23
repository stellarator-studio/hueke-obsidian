// Periods of schedules and installment plans that Core posts by itself: which transactions they
// are, and what their rule says of them.

import { Hueke, parse, type Transaction } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { isPosted, rulePeriod } from "../../srcs/ledger/periods";
import { DECLARATIONS } from "../helpers";

const NOW = "2026-12-10";
const TEXT = `${DECLARATIONS}
schedule %rent "Rent" @landlord #home
    ;; contract: A-12
    from 2026-11-05
    every 1 month
    Expenses:Housing   15000 NTD  #housing
        ;; note: "second floor"
        - Room  = 15000 NTD
    Bank:Checking

schedule %dollars "Dollars"
    from 2026-12-01
    every 1 month
    Bank:USD        10.50 USD @ 32 NTD
    Bank:Checking

2026-10-01 "Scooter"
    Assets:Scooter     12000 NTD
    Liabilities:Loan  -12000 NTD  #installment:scooter

installment %scooter "Scooter"
    principal 12000 NTD
    count 12
    method amortized
    rate 12%
    from 2026-11-15
    every 1 month
    override n1 interest 0 NTD
    Liabilities:Loan   amount
    Expenses:Interest  interest
    Bank:Checking
`;

function load(text: string, now = NOW): Hueke {
  const hueke = new Hueke({ now });
  hueke.load("main.hueke", parse("main.hueke", text));
  hueke.init("main.hueke");
  return hueke;
}

function of(ledger: Hueke, id: string): Transaction {
  const tx = ledger.transactions.find((t) => t.id === id);
  if (!tx) throw new Error(`no transaction ${id}`);
  return tx;
}

describe("periods Core posted", () => {
  it("are told from what is written", () => {
    const ledger = load(TEXT);
    expect(ledger.transactions.map((t) => [t.id, isPosted(t)])).toEqual([
      ["~1", false],
      ["rent/2026-11", true],
      ["scooter/n1", true],
      ["dollars/2026-12", true],
      ["rent/2026-12", true],
    ]);
  });
});

describe("what a rule says of a period", () => {
  it("follows the day an override gives the period", () => {
    const text = TEXT.replace(
      "    Expenses:Housing   15000 NTD",
      "    override 2026-12 date 2026-12-08\n    Expenses:Housing   15000 NTD",
    );
    const ledger = load(text);
    const day = (id: string) => rulePeriod(ledger, of(ledger, id))?.record.effective;
    expect([day("rent/2026-11"), day("rent/2026-12")]).toEqual(["2026-11-05", "2026-12-08"]);
  });
});
