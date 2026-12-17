import { describe, expect, it } from "vitest";
import { perLedger, perLedgerKey, recordOf } from "../../srcs/ledger/memo";
import { DECLARATIONS, ledger } from "../helpers";

const TEXT = `${DECLARATIONS}
2026-10-01 * %t_lunch "Lunch"
    Expenses:Food    120 NTD  %p_food
    Assets:Cash
`;

describe("perLedger", () => {
  it("works a value out once per ledger", () => {
    let runs = 0;
    const count = perLedger((l) => {
      runs++;
      return l.transactions.length;
    });
    const a = ledger(TEXT);
    const b = ledger(TEXT);
    expect([count(a), count(a), count(b)]).toEqual([1, 1, 1]);
    expect(runs).toBe(2);
  });
});

describe("perLedgerKey", () => {
  it("works a value out once per ledger and key", () => {
    const keys: string[] = [];
    const work = perLedgerKey((_l, key) => {
      keys.push(key);
      return key.length;
    });
    const a = ledger(TEXT);
    expect([work(a, "month"), work(a, "week"), work(a, "month")]).toEqual([5, 4, 5]);
    expect(keys).toEqual(["month", "week"]);
  });
});

describe("recordOf", () => {
  const hueke = ledger(TEXT);

  it("finds a transaction, or a posting with its transaction, by ID", () => {
    const lunch = recordOf(hueke, "t_lunch");
    expect(lunch?.transaction.description).toBe("Lunch");
    expect(lunch).not.toHaveProperty("posting");
    const food = recordOf(hueke, "p_food");
    expect(food?.transaction).toBe(lunch?.transaction);
    expect(food?.posting?.account).toBe("Expenses:Food");
  });

  it("finds nothing for an ID that names neither", () => {
    expect(recordOf(hueke, "none")).toBeUndefined();
  });
});
