import { describe, expect, it } from "vitest";
import { asWritten } from "../../srcs/ledger/convert";
import { sheetShares } from "../../srcs/ledger/sheet";
import { DECLARATIONS, ledger } from "../helpers";

describe("sheetShares", () => {
  const sheet = ledger(`${DECLARATIONS}
2026-09-01 * "Opening"
    Assets:Bank:Checking     1000 NTD
    Assets:Bank:Saving       2000 NTD
    Assets:Cash               300 NTD
    Equity:Opening          -3300 NTD

2026-09-02 * "Old wallet"
    Assets:Wallet             100 NTD
    Equity:Opening           -100 NTD

2026-09-03 * "Emptied"
    Assets:Cash               100 NTD
    Assets:Wallet            -100 NTD

2026-10-05 * "Card"
    Expenses:Food             200 NTD
    Liabilities:Card         -200 NTD

2026-10-10 * "Move"
    Assets:Bank:Saving        500 NTD
    Assets:Bank:Checking     -500 NTD
`);
  const rows = (type: "asset" | "liability", account?: string): unknown[] =>
    sheetShares(sheet, "month", "2026-10-15", type, asWritten("NTD"), account).map((s) => [
      s.account,
      s.balance.value,
      s.change.value,
      s.parts !== undefined,
    ]);

  it("gives each account's balance at the period's end and its change in the period", () => {
    expect(rows("asset")).toEqual([
      ["Assets:Bank", "3000", "0", true],
      ["Assets:Cash", "400", "0", false],
    ]);
    expect(rows("liability")).toEqual([["Liabilities:Card", "-200", "-200", false]]);
  });

  it("goes one level down under an account, with what each part is made of", () => {
    expect(rows("asset", "Assets:Bank")).toEqual([
      ["Assets:Bank:Checking", "500", "-500", false],
      ["Assets:Bank:Saving", "2500", "500", false],
    ]);
    const [bank] = sheetShares(sheet, "month", "2026-10-15", "asset", asWritten("NTD"));
    expect(bank?.parts?.map((p) => p.amount.value)).toEqual(["500", "2500"]);
  });

  it("splits an obligation account into its obligations by entity", () => {
    const lent = ledger(`${DECLARATIONS}
entity NAT
entity KEN

2026-10-01 * "Lunch"
    Assets:Receivable:lunch    400 NTD @NAT
    Assets:Cash               -400 NTD

2026-10-02 * "Taxi"
    Assets:Receivable:taxi     100 NTD @NAT
    Assets:Cash               -100 NTD

2026-10-03 * "Book"
    Assets:Receivable:book     300 NTD @KEN
    Assets:Cash               -300 NTD
`);
    const [receivable] = sheetShares(lent, "month", "2026-10-15", "asset", asWritten("NTD")).filter(
      (s) => s.account === "Assets:Receivable",
    );
    expect(receivable?.parts?.map((p) => p.amount.value).sort()).toEqual(["300", "500"]);
    expect(
      sheetShares(lent, "month", "2026-10-15", "asset", asWritten("NTD"), "Assets:Receivable")
        .map((s) => [s.entities, s.balance.value, s.change.value])
        .sort(),
    ).toEqual([
      [["KEN"], "300", "300"],
      [["NAT"], "500", "500"],
    ]);
  });

  it("leaves out an account with neither a balance nor a change", () => {
    expect(rows("asset").map((r) => (r as unknown[])[0])).not.toContain("Assets:Wallet");
  });
});
