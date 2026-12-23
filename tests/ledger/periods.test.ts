// Periods of schedules and installment plans that Core posts by itself: which transactions they
// are.

import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { isPosted } from "../../srcs/ledger/periods";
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
