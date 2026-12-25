import { describe, expect, it } from "vitest";
import {
  canRefund,
  namingPatch,
  refundAnchor,
  refundPostings,
  refundProgress,
} from "../../srcs/ledger/refunds";
import { DECLARATIONS, ledger, record, transactionOf } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-11 * %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD

2026-10-12 * "Taxi refund, part" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport   -100 NTD

2026-10-12 * %t_book "Book"
    Expenses:Books        500 NTD
    Expenses:Shipping      60 NTD
    Assets:Cash          -560 NTD

2026-10-14 * "Book refund" #refund:t_book
    Assets:Cash           500 NTD
    Expenses:Books       -500 NTD

2026-10-15 * %t_lamp "Lamp"
    Expenses:Home         800 NTD
    Assets:Cash          -800 NTD

2026-10-16 * "Lamp refund with compensation" #refund:t_lamp
    Assets:Cash           900 NTD
    Expenses:Home        -900 NTD

2026-10-17 * %t_mug "Mug"
    Expenses:Home         200 NTD
    Assets:Cash          -200 NTD

2026-10-18 ! "Mug refund, planned" #refund:t_mug
    Assets:Cash           200 NTD
    Expenses:Home        -200 NTD

2026-10-19 * %t_sale "Sale"
    Assets:Cash           1000 NTD
    Income:Sales         -1000 NTD

2026-10-20 * "Sale refund, part" #refund:t_sale
    Income:Sales           400 NTD
    Assets:Cash           -400 NTD

2026-10-21 * "Lunch"
    Expenses:Food         120 NTD
    Assets:Cash          -120 NTD
`);

describe("refundProgress", () => {
  it("measures a refund in part on the original's expense account", () => {
    const p = refundProgress(hueke, "refund:t_taxi");
    expect(p?.state).toBe("partial");
    expect(p?.original.description).toBe("Taxi");
    expect(p?.lines).toEqual([
      {
        account: "Expenses:Transport",
        original: { value: "300", commodity: "NTD" },
        refunded: { value: "100", commodity: "NTD" },
        state: "partial",
      },
    ]);
  });

  it("is full only when every income and expense line is", () => {
    const p = refundProgress(hueke, "refund:t_book");
    expect(p?.lines.map((x) => [x.account, x.state])).toEqual([
      ["Expenses:Books", "full"],
      ["Expenses:Shipping", "none"],
    ]);
    expect(p?.state).toBe("partial");
  });

  it("marks a refund beyond the original", () => {
    expect(refundProgress(hueke, "refund:t_lamp")?.state).toBe("exceeds");
  });

  it("counts only occurred refunds", () => {
    const p = refundProgress(hueke, "refund:t_mug");
    expect(p?.state).toBe("none");
    expect(p?.lines[0]?.refunded).toEqual({ value: "0", commodity: "NTD" });
  });

  it("measures an income original the other way", () => {
    const p = refundProgress(hueke, "refund:t_sale");
    expect(p?.state).toBe("partial");
    expect(p?.lines[0]).toMatchObject({
      account: "Income:Sales",
      original: { value: "1000", commodity: "NTD" },
      refunded: { value: "400", commodity: "NTD" },
    });
  });

  it("has nothing for a tag whose anchor names no record", () => {
    expect(refundProgress(hueke, "refund:nowhere")).toBeUndefined();
  });
});

describe("a refund naming a posting", () => {
  const lottery = ledger(`${DECLARATIONS}
2026-10-05 * %t_lottery "Stock lottery" @broker
    Assets:Receivable:lottery-1005    50000 NTD  %p_subscription @broker
    Expenses:Fees                        20 NTD
    Bank:Checking                    -50020 NTD

2026-10-08 * "Lottery not won" #refund:p_subscription
    Assets:Receivable:lottery-1005   -50000 NTD
    Bank:Checking                     50000 NTD
`);
  it("measures that posting alone, whatever its account", () => {
    const p = refundProgress(lottery, "refund:p_subscription");
    expect(p?.original.description).toBe("Stock lottery");
    expect(p?.posting?.id).toBe("p_subscription");
    expect(p?.state).toBe("full");
    expect(p?.lines).toEqual([
      {
        account: "Assets:Receivable:lottery-1005",
        original: { value: "50000", commodity: "NTD" },
        refunded: { value: "50000", commodity: "NTD" },
        state: "full",
      },
    ]);
  });

  it("leaves the posting out when the tag names a transaction", () => {
    expect(refundProgress(hueke, "refund:t_taxi")).not.toHaveProperty("posting");
  });
});

describe("canRefund", () => {
  it.each([
    ["Taxi", true],
    ["Book", true],
    ["Sale", true],
    ["Lunch", true],
    // Only planned to be refunded.
    ["Mug", true],
    // Refunded beyond the original.
    ["Lamp", false],
    ["Mug refund, planned", false],
  ])("of %s is %s", (description, can) => {
    expect(canRefund(hueke, transactionOf(hueke, description))).toBe(can);
  });

  it("is not of one refunded in full, a move between accounts, or a period", () => {
    const other = ledger(`${DECLARATIONS}
schedule %rent "Rent"
    from 2026-10-05
    every 1 month
    Expenses:Housing   15000 NTD
    Bank:Checking

2026-10-05 * %rent/2026-10 "Rent paid"
    Expenses:Housing   15000 NTD
    Bank:Checking

2026-10-11 * %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash

2026-10-12 * "Taxi refund" #refund:t_taxi
    Assets:Cash           300 NTD
    Expenses:Transport

2026-10-13 * "Withdrawal"
    Assets:Cash          1000 NTD
    Bank:Checking
`);
    for (const description of ["Rent paid", "Taxi", "Withdrawal"])
      expect(canRefund(other, transactionOf(other, description))).toBe(false);
  });
});

describe("refundPostings", () => {
  const starting = (description: string) =>
    refundPostings(hueke, transactionOf(hueke, description)).map(({ from, amount }) => [
      from.account,
      amount,
    ]);

  it("turns every posting while nothing is refunded", () => {
    expect(starting("Lunch")).toEqual([
      ["Expenses:Food", "turned"],
      ["Assets:Cash", "turned"],
    ]);
    expect(starting("Mug")).toEqual([
      ["Expenses:Home", "turned"],
      ["Assets:Cash", "turned"],
    ]);
  });

  it("takes what is left once part is refunded, against the original's sign", () => {
    expect(starting("Taxi")).toEqual([
      ["Expenses:Transport", { value: "-200", commodity: "NTD" }],
      ["Assets:Cash", "none"],
    ]);
    expect(starting("Sale")).toEqual([
      ["Assets:Cash", "none"],
      ["Income:Sales", { value: "600", commodity: "NTD" }],
    ]);
  });

  it("leaves out an account refunded in full", () => {
    expect(starting("Book")).toEqual([
      ["Expenses:Shipping", { value: "-60", commodity: "NTD" }],
      ["Assets:Cash", "none"],
    ]);
  });

  it("has what is left of an account once, though the original has two postings on it", () => {
    const twice = ledger(`${DECLARATIONS}
2026-10-11 * %t_shop "Shop"
    Expenses:Food    100 NTD
    Expenses:Food     50 NTD
    Assets:Cash

2026-10-12 * "Part" #refund:t_shop
    Assets:Cash       30 NTD
    Expenses:Food
`);
    expect(refundPostings(twice, transactionOf(twice, "Shop")).map(({ amount }) => amount)).toEqual(
      [{ value: "-120", commodity: "NTD" }, "none"],
    );
  });
});

describe("naming the original", () => {
  const TWO = `
2026-10-21 * "Lunch"
    Expenses:Food   120 NTD
    Assets:Cash
`;
  const lunch = ledger(`${DECLARATIONS}${TWO}`);
  const refund = record(
    '2026-10-22 "Lunch" #refund:t_20261021\n    Assets:Cash  120 NTD\n    Expenses:Food\n',
  );

  it("uses its own ID, or one of its day that nothing has", () => {
    expect(refundAnchor(hueke, transactionOf(hueke, "Taxi"))).toBe("t_taxi");
    expect(refundAnchor(lunch, transactionOf(lunch, "Lunch"))).toBe("t_20261021");
    const taken = ledger(`${DECLARATIONS}${TWO}
2026-10-21 * %t_20261021 "Tea"
    Expenses:Food    30 NTD
    Assets:Cash

account Assets:Card %t_20261021_2
`);
    expect(refundAnchor(taken, transactionOf(taken, "Lunch"))).toBe("t_20261021_3");
  });

  it("gives it the ID only when it has none and the refund names it", () => {
    const tx = transactionOf(lunch, "Lunch");
    expect(namingPatch(lunch, tx, "t_20261021", refund)?.text).toContain(
      '2026-10-21 * %t_20261021 "Lunch"',
    );
    expect(namingPatch(lunch, tx, "t_20261021", { ...refund, tags: [] })).toBeUndefined();
    const taxi = transactionOf(hueke, "Taxi");
    expect(namingPatch(hueke, taxi, "t_taxi", refund)).toBeUndefined();
  });
});
