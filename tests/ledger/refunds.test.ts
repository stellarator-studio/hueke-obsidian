import { describe, expect, it } from "vitest";
import { refundProgress } from "../../srcs/ledger/refunds";
import { DECLARATIONS, ledger } from "../helpers";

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
