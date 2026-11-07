import { describe, expect, it } from "vitest";
import { roundedValue, shownName, valueText } from "../../srcs/ledger/format";
import { diagnosticPlace } from "../../srcs/ledger/place";
import { postingRows } from "../../srcs/ledger/rows";
import { statusOf } from "../../srcs/ledger/status";
import { check, query } from "@hueke/hueke";
import { DECLARATIONS, ledger } from "../helpers";

describe("valueText", () => {
  it("pads to the commodity's precision and groups thousands", () => {
    const text = valueText(ledger(DECLARATIONS));
    expect(text({ value: "-1234567", commodity: "NTD" })).toBe("-1,234,567");
    expect(text({ value: "1234.5", commodity: "USD" })).toBe("1,234.50");
    expect(text({ value: "1000/3", commodity: "NTD" })).toBe("1,000/3");
  });

  it("uses the ledger's marks", () => {
    const text = valueText(
      ledger(`option decimal-mark ,
option group-mark .
commodity EUR
    precision 2
`),
    );
    expect(text({ value: "1234.5", commodity: "EUR" })).toBe("1.234,50");
  });
});

describe("roundedValue", () => {
  it("rounds halves away from zero and drops trailing zeros", () => {
    expect(roundedValue("12.3456", 2)).toBe("12.35");
    expect(roundedValue("-12.345", 2)).toBe("-12.35");
    expect(roundedValue("12.344", 2)).toBe("12.34");
    expect(roundedValue("12.3", 4)).toBe("12.3");
    expect(roundedValue("1.996", 2)).toBe("2");
    expect(roundedValue("0.004", 2)).toBe("0");
    expect(roundedValue("-0.004", 2)).toBe("0");
    expect(roundedValue("1234567", 0)).toBe("1234567");
  });

  it("writes a fraction as a decimal", () => {
    expect(roundedValue("1000/3", 2)).toBe("333.33");
    expect(roundedValue("-2000/3", 2)).toBe("-666.67");
    expect(roundedValue("1/8", 2)).toBe("0.13");
  });
});

describe("postingRows", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch" @NAT
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD
    Assets:Cash                   -1000 NTD

2026-10-12 ! "Planned"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
`);

  it("gives each posting its date on the axis and its transaction", () => {
    const rows = postingRows(hueke, query(hueke).accounts("Assets:Cash").postings(), "effective");
    expect(rows.map((r) => [r.date, r.transaction.description])).toEqual([["2026-10-11", "Lunch"]]);
  });
});

describe("statusOf", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Cleared"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD

2026-10-12 "Pending"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD

2026-10-13 ! "Planned"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
`);

  it("tells cleared, pending and planned transactions apart", () => {
    expect(hueke.transactions.map((tx) => [tx.description, statusOf(tx)])).toEqual([
      ["Cleared", "cleared"],
      ["Pending", "pending"],
      ["Planned", "planned"],
    ]);
  });
});

describe("shownName", () => {
  it("uses display names only when asked", () => {
    const hueke = ledger(`${DECLARATIONS}
account Bank:Checking
    display-name "Main bank"
entity NAT
    display-name "Natalie"
`);
    expect(shownName(hueke, false).account("Bank:Checking")).toBe("Bank:Checking");
    expect(shownName(hueke, true).account("Bank:Checking")).toBe("Main bank");
    expect(shownName(hueke, true).entity("NAT")).toBe("Natalie");
    expect(shownName(hueke, true).account("Assets:Cash")).toBe("Assets:Cash");
  });
});

describe("diagnosticPlace", () => {
  it("gives the line and column of a diagnostic", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-12 * "Unbalanced"
    Expenses:Food     100 NTD
    Assets:Cash       -90 NTD
`);
    const [d] = check(hueke).filter((x) => x.code === "txn.unbalanced");
    expect(d && diagnosticPlace(hueke, d)).toEqual({ source: "main.hueke", line: 15, column: 1 });
  });
});
