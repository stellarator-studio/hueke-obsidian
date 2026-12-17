import { describe, expect, it } from "vitest";
import { statusOf } from "../../srcs/ledger/status";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-01 * "Cleared"
    Expenses:Food    100 NTD
    Assets:Cash

2026-10-02 "Recorded"
    Expenses:Food    100 NTD
    * Assets:Cash

2026-12-01 ! "Planned"
    Expenses:Food    100 NTD
    * Assets:Cash

2026-10-03 # "Cancelled"
    Expenses:Food    100 NTD
    Assets:Cash
`);
const tx = (description: string) => {
  const found = hueke.transactions.find((t) => t.description === description);
  if (!found) throw new Error(description);
  return found;
};

describe("statusOf", () => {
  it("gives a transaction's state from its occurrence, then its status", () => {
    expect(statusOf(tx("Cleared"))).toBe("cleared");
    expect(statusOf(tx("Recorded"))).toBe("pending");
    expect(statusOf(tx("Planned"))).toBe("planned");
    expect(statusOf(tx("Cancelled"))).toBe("cancelled");
  });

  it("gives a posting its own status, under its transaction's occurrence", () => {
    const [food, cash] = tx("Recorded").postings;
    expect(food && statusOf(tx("Recorded"), food)).toBe("pending");
    expect(cash && statusOf(tx("Recorded"), cash)).toBe("cleared");
    const [, planned] = tx("Planned").postings;
    expect(planned && statusOf(tx("Planned"), planned)).toBe("planned");
  });
});
