import { describe, expect, it } from "vitest";
import {
  accountBalances,
  accountChanges,
  accountingRange,
  axisTicks,
  BALANCE_SHEET,
  categoryShares,
  primaryShares,
  sheetShares,
  cashFlow,
  flowRoots,
  incomeExpense,
  mainCommodity,
  periodDays,
  periodsBetween,
  periodTime,
  plainAccounts,
  primaryTagCommodities,
  primaryTagShares,
  rootTotals,
  shiftDate,
} from "../../srcs/ledger/dashboard";
import { asWritten } from "../../srcs/ledger/convert";
import { NO_FILTERS, type Filters } from "../../srcs/ledger/filters";
import { netWorth } from "../../srcs/ledger/trend";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account Bank:Checking
    primary NTD
account Liabilities:Card
    primary NTD

2026-09-25 * "Salary"
    Bank:Checking        50000 NTD
    Income:Salary       -50000 NTD

2026-10-11 * "Lunch" @NAT
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD
    Assets:Cash                   -1000 NTD

2026-10-12 * "Groceries"
    Expenses:Food        300 NTD
    Liabilities:Card    -300 NTD

2026-10-31=2026-11-01 * "Late salary"
    Bank:Checking        1000 NTD
    Income:Salary       -1000 NTD
`);

describe("accountBalances", () => {
  const rows = (f: Partial<Filters> = {}): (readonly [string, string[]])[] =>
    accountBalances(hueke, { ...NO_FILTERS, ...f }, "2026-11-30").map(
      (r) => [r.account, r.amounts.map((a) => a.value)] as const,
    );

  it("gives the balances as of today of assets, liabilities and equity only", () => {
    expect(plainAccounts(hueke, BALANCE_SHEET)).not.toContain("Assets:Receivable");
    const all = rows();
    expect(all).toContainEqual(["Assets:Cash", ["-1000"]]);
    expect(all).toContainEqual(["Bank:Checking", ["51000"]]);
    expect(all).toContainEqual(["Liabilities:Card", ["-300"]]);
    expect(all.some(([a]) => a.startsWith("Expenses") || a.startsWith("Income"))).toBe(false);
  });

  it("lists an obligation account as one row, without its obligations", () => {
    const all = rows();
    expect(all).toContainEqual(["Assets:Receivable", ["400"]]);
    expect(all.some(([a]) => a.includes("lunch-1011"))).toBe(false);
  });

  it("counts postings up to the date as of which", () => {
    expect(rows({ at: "2026-09-30" })).toContainEqual(["Bank:Checking", ["50000"]]);
  });

  it("gives every account's change in a period, income and expense too", () => {
    const changed = rows({ period: "2026-10" });
    expect(changed).toContainEqual(["Expenses:Food", ["900"]]);
    expect(changed).toContainEqual(["Assets:Cash", ["-1000"]]);
    expect(changed.some(([a]) => a === "Income:Salary")).toBe(true);
  });
});

describe("accountChanges", () => {
  const changes = (period: string): (readonly [string, string[]])[] =>
    accountChanges(hueke, "month", period)
      .filter((r) => r.depth > 1)
      .map((r) => [r.account, r.amounts.map((a) => a.value)] as const);

  it("lists every account that changed in the period on the accounting axis", () => {
    expect(changes("2026-10")).toEqual([
      ["Assets:Cash", ["-1000"]],
      ["Assets:Receivable", ["400"]],
      ["Expenses:Food", ["900"]],
      ["Liabilities:Card", ["-300"]],
    ]);
  });

  it("puts a transaction in the period of its accounting time", () => {
    expect(changes("2026-11")).toEqual([
      ["Bank:Checking", ["1000"]],
      ["Income:Salary", ["-1000"]],
    ]);
  });
});

describe("rootTotals", () => {
  it("adds up the roots of the types asked for, from their subtotals", () => {
    const rows = accountChanges(hueke, "month", "2026-10");
    // The receivable counts in the assets' subtotal.
    expect(rootTotals(hueke, rows, ["asset"])).toEqual([{ value: "-600", commodity: "NTD" }]);
    expect(rootTotals(hueke, rows, ["liability"])).toEqual([{ value: "-300", commodity: "NTD" }]);
    expect(rootTotals(hueke, rows, ["asset", "liability"])).toEqual([
      { value: "-900", commodity: "NTD" },
    ]);
    expect(rootTotals(hueke, rows, ["equity"])).toEqual([]);
  });

  it("counts every root of a type, such as two asset roots", () => {
    const rows = accountChanges(hueke, "month", "2026-11");
    expect(rootTotals(hueke, rows, ["asset"])).toEqual([{ value: "1000", commodity: "NTD" }]);
    expect(rootTotals(hueke, rows, ["liability"])).toEqual([]);
  });
});

describe("cashFlow", () => {
  const flow = (period: string): (readonly [string, string[]])[] =>
    cashFlow(hueke, period)
      .filter((r) => !r.subtotal)
      .map((r) => [r.account, r.amounts.map((a) => a.value)] as const);

  it("gives the asset accounts' net change on the effective axis, without obligations", () => {
    expect(flow("2026-10")).toEqual([
      ["Assets:Cash", ["-1000"]],
      ["Bank:Checking", ["1000"]],
    ]);
  });

  it("stops at the end of the period", () => {
    expect(flow("2026-10-01..2026-10-30")).toEqual([["Assets:Cash", ["-1000"]]]);
  });
});

describe("netWorth by accounting time", () => {
  it("counts a transaction in the period of its accounting time", () => {
    const periods = periodsBetween(hueke, "month", "2026-09-01", "2026-11-30");
    expect(netWorth(hueke, "month", periods, "NTD", "accounting")).toEqual([
      "50000",
      "49100",
      "50100",
    ]);
    expect(netWorth(hueke, "month", periods, "NTD")).toEqual(["50000", "50100", "50100"]);
  });
});

describe("incomeExpense", () => {
  it("totals income and expense by period on the accounting axis, empty periods included", () => {
    const periods = periodsBetween(hueke, "month", "2026-09-30", "2026-12-15");
    expect(periods.map((p) => p.label)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(
      incomeExpense(hueke, "month", periods).map((p) => [
        p.period.label,
        p.income.map((a) => a.value),
        p.expense.map((a) => a.value),
        p.total.map((a) => a.value),
      ]),
    ).toEqual([
      ["2026-09", ["-50000"], [], ["-50000"]],
      ["2026-10", [], ["900"], ["900"]],
      ["2026-11", ["-1000"], [], ["-1000"]],
      ["2026-12", [], [], []],
    ]);
    expect(mainCommodity(incomeExpense(hueke, "month", periods))).toBe("NTD");
    expect(flowRoots(hueke)).toEqual({ income: "Income", expense: "Expenses" });
  });

  it("keeps only the chosen commodity", () => {
    const periods = periodsBetween(hueke, "year", "2026-11-03", "2026-11-03");
    expect(incomeExpense(hueke, "year", periods, ["USD"])[0]?.income).toEqual([]);
    expect(incomeExpense(hueke, "year", periods, ["NTD"])[0]?.income).toEqual([
      { value: "-51000", commodity: "NTD" },
    ]);
  });
});

describe("periods", () => {
  it("steps through each kind of period, with Core's labels", () => {
    const labels = (bucket: Parameters<typeof periodsBetween>[1], first: string, last: string) =>
      periodsBetween(hueke, bucket, first, last).map((p) => p.label);
    expect(labels("quarter", "2025-08-10", "2026-02-10")).toEqual([
      "2025-Q3",
      "2025-Q4",
      "2026-Q1",
    ]);
    expect(labels("week", "2026-12-26", "2027-01-02")).toEqual(["2026-W52", "2027-W01"]);
    expect(labels("year", "2025-05-05", "2026-05-05")).toEqual(["2025", "2026"]);
  });
});

describe("shiftDate", () => {
  it("moves weeks from the date, longer periods from the 1st", () => {
    expect(shiftDate("2026-12-28", "week", 1)).toBe("2027-01-04");
    expect(shiftDate("2026-01-31", "month", 1)).toBe("2026-02-01");
    expect(shiftDate("2026-01-15", "month", -1)).toBe("2025-12-01");
    expect(shiftDate("2026-11-20", "quarter", 1)).toBe("2027-02-01");
    expect(shiftDate("2026-05-05", "year", -2)).toBe("2024-05-01");
  });
});

describe("periodDays", () => {
  it("gives a period's first and last days, a week from the ledger's first day of the week", () => {
    expect(periodDays(hueke, "week", "2026-11-13")).toEqual({
      first: "2026-11-09",
      last: "2026-11-15",
    });
    const sunday = ledger(`option week-start sunday\n${DECLARATIONS}`);
    expect(periodDays(sunday, "week", "2026-11-13")).toEqual({
      first: "2026-11-08",
      last: "2026-11-14",
    });
    expect(periodDays(hueke, "month", "2028-02-10")).toEqual({
      first: "2028-02-01",
      last: "2028-02-29",
    });
    expect(periodDays(hueke, "quarter", "2026-08-15")).toEqual({
      first: "2026-07-01",
      last: "2026-09-30",
    });
    expect(periodDays(hueke, "year", "2026-08-15")).toEqual({
      first: "2026-01-01",
      last: "2026-12-31",
    });
  });
});

describe("periodTime", () => {
  it("turns a quarter label into the months it covers", () => {
    expect(periodTime("quarter", "2026-Q4")).toBe("2026-10..2026-12");
    expect(periodTime("quarter", "2026-Q1")).toBe("2026-01..2026-03");
    expect(periodTime("month", "2026-10")).toBe("2026-10");
    expect(periodTime("week", "2026-W45")).toBe("2026-W45");
  });
});

describe("axisTicks", () => {
  it("marks where a year starts", () => {
    expect(axisTicks("month", ["2025-12", "2026-01", "2026-02"])).toEqual([
      { short: "12", marker: "2025" },
      { short: "1", marker: "2026" },
      { short: "2" },
    ]);
    expect(axisTicks("quarter", ["2026-Q4", "2027-Q1"]).map((x) => x.marker)).toEqual([
      "2026",
      "2027",
    ]);
    expect(axisTicks("week", ["2026-W52", "2027-W01"])).toEqual([
      { short: "W52", marker: "2026" },
      { short: "W01", marker: "2027" },
    ]);
    expect(axisTicks("year", ["2025", "2026"])).toEqual([{ short: "2025" }, { short: "2026" }]);
  });
});

describe("periodsBetween", () => {
  it("lists every period from the first date's to the last date's", () => {
    const labels = (bucket: Parameters<typeof periodsBetween>[1], a: string, b: string) =>
      periodsBetween(hueke, bucket, a, b).map((p) => p.label);
    expect(labels("month", "2026-09-25", "2026-12-01")).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(labels("quarter", "2026-09-25", "2026-10-01")).toEqual(["2026-Q3", "2026-Q4"]);
    expect(labels("week", "2026-12-28", "2027-01-05")).toEqual(["2027-W01", "2027-W02"]);
    expect(labels("year", "2026-01-01", "2026-12-31")).toEqual(["2026"]);
  });

  it("knows the dates the ledger covers on the accounting axis", () => {
    expect(accountingRange(hueke)).toEqual({ first: "2026-09-25", last: "2026-11-01" });
  });

  it("leaves planned and cancelled transactions out of the range", () => {
    const later = ledger(`${DECLARATIONS}
2026-10-01 * "Lunch"
    Expenses:Food     120 NTD
    Assets:Cash

2030-01-01 ! "Loan payment"
    Expenses:Interest   500 NTD
    Assets:Cash

2031-01-01 # "Cancelled"
    Expenses:Food     100 NTD
    Assets:Cash
`);
    expect(accountingRange(later)).toEqual({ first: "2026-10-01", last: "2026-10-01" });
  });
});

describe("categoryShares", () => {
  const spending = ledger(`${DECLARATIONS}
2026-10-01 * "Lunch"
    Expenses:Food:Lunch     120 NTD
    Expenses:Food:Dinner    200 NTD
    Expenses:Transport       50 NTD
    Expenses:Transport       2.50 USD
    Expenses                 10 NTD
    Assets:Cash            -380 NTD
    Assets:Cash           -2.50 USD

2026-10-02 * "Salary"
    Assets:Cash            1000 NTD
    Income:Salary         -1000 NTD
`);
  const shares = (type: "income" | "expense", commodity: string, of = spending): unknown[] =>
    categoryShares(of, "month", "2026-10", type, asWritten(commodity), "").map((s) => [
      s.account,
      s.amount.value,
    ]);

  it("gives each top-level category with its sub-accounts, and a root's own postings", () => {
    expect(shares("expense", "NTD")).toEqual([
      ["Expenses", "10"],
      ["Expenses:Food", "320"],
      ["Expenses:Transport", "50"],
    ]);
    expect(shares("income", "NTD")).toEqual([["Income:Salary", "-1000"]]);
  });

  it("takes a quarter as the months it covers", () => {
    expect(
      categoryShares(hueke, "quarter", "2026-Q4", "expense", asWritten("NTD"), "").map(
        (x) => x.amount.value,
      ),
    ).toEqual(["900"]);
    expect(categoryShares(hueke, "month", "2026-11", "expense", asWritten("NTD"), "")).toEqual([]);
  });

  it("keeps only the categories with the commodity", () => {
    expect(shares("expense", "USD")).toEqual([["Expenses:Transport", "2.5"]]);
  });

  it("keeps the two sides apart when income and expense are combined", () => {
    const combined = ledger(`option income-expense on
${DECLARATIONS}
2026-10-01 * "Refund and lunch"
    Expenses:Food     300 NTD
    Income:Food      -100 NTD
    Income:Salary   -1000 NTD
    Assets:Cash       800 NTD
`);
    expect(shares("expense", "NTD", combined)).toEqual([["IncomeExpenses:Food", "300"]]);
    expect(shares("income", "NTD", combined)).toEqual([
      ["IncomeExpenses:Food", "-100"],
      ["IncomeExpenses:Salary", "-1000"],
    ]);
  });
});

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
    expect(bank?.parts?.map((p) => [p.name, p.amount.value])).toEqual([
      ["Checking", "500"],
      ["Saving", "2500"],
    ]);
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
    expect(receivable?.parts?.map((p) => [p.name, p.amount.value]).sort()).toEqual([
      ["KEN", "300"],
      ["NAT", "500"],
    ]);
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

describe("primaryShares", () => {
  const trip = (merged: boolean) =>
    ledger(`${DECLARATIONS}${merged ? "option income-expense on Flow\n" : ""}
2026-10-01..2026-10-03 %trip "Trip to Kyoto"

2026-10-01 * "Hotel" ^trip
    Expenses:Lodging        3000 NTD
    Expenses:Fees             30 NTD
    Assets:Cash            -3030 NTD

2026-10-02 * "Lunch" ^trip
    Expenses:Food:Lunch      200 NTD
    Assets:Cash             -200 NTD

2026-10-05 * "Dinner"
    Expenses:Food:Dinner     300 NTD
    Assets:Cash             -300 NTD

2026-10-06 * "Concert" ^show
    Expenses:Fun             500 NTD
    Assets:Cash             -500 NTD
`);
  const shares = (of: ReturnType<typeof trip>): unknown[] =>
    primaryShares(of, "month", "2026-10", "expense", asWritten("NTD"), "").map((s) => [
      s.primaryTag ?? s.account,
      s.name,
      s.amount.value,
    ]);

  it("gives each primary tag a share first, named by its anchor's record, then the categories of the rest", () => {
    expect(shares(trip(false))).toEqual([
      ["show", "^show", "500"],
      ["trip", "Trip to Kyoto", "3230"],
      ["Expenses:Food", "Food", "300"],
    ]);
  });

  it("keeps the categories of two roots of one type apart, and a root's own postings", () => {
    const two = ledger(`${DECLARATIONS}
account-root Spending expense

2026-10-01 * "Groceries"
    Expenses:Food           100 NTD
    Spending:Food            40 NTD
    Spending                  7 NTD
    Assets:Cash            -147 NTD
`);
    expect(
      primaryShares(two, "month", "2026-10", "expense", asWritten("NTD"), "").map((x) => [
        x.account,
        x.amount.value,
      ]),
    ).toEqual(
      categoryShares(two, "month", "2026-10", "expense", asWritten("NTD"), "").map((x) => [
        x.account,
        x.amount.value,
      ]),
    );
  });

  it("finds the categories under a merged income and expense root", () => {
    expect(shares(trip(true)).map((x) => (x as unknown[])[2])).toEqual(["500", "3230", "300"]);
  });
});

describe("primaryTagShares", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-01..2026-10-03 %trip "Trip to Kyoto"

2025-12-20 * "Flight" ^trip
    Expenses:Travel:Flight  9000 NTD
    Assets:Cash            -9000 NTD

2026-10-01 * "Hotel" ^trip
    Expenses:Lodging        3000 NTD
    Assets:Cash            -3000 NTD

2026-10-02 * "Lunch"
    Expenses:Food            200 NTD #trip
    Expenses:Fun             100 NTD
    Assets:Cash             -300 NTD

2026-10-04 * "Hotel refund" ^trip
    Assets:Cash              500 NTD
    Income:Refund           -500 NTD

2026-10-05 * "Snack" #trip
    Expenses:Food            5 USD
    Assets:Cash             -5 USD

2026-10-05 * "Taxi" ^trip
    Expenses:Transport     150 NTD #trip
    Assets:Cash           -150 NTD

2026-10-06 * "Bus" ^trip
    Expenses:Transport       2 USD
    Assets:Cash             -2 USD

2026-10-06 * "Friend's ticket" ^trip
    Assets:Receivable:ticket   800 NTD
    Assets:Cash               -800 NTD

2099-01-01 ! "Next trip deposit" ^trip
    Expenses:Lodging        1000 NTD
    Assets:Cash            -1000 NTD
`);
  const shares = (type: "income" | "expense", commodity: string): unknown[] =>
    primaryTagShares(hueke, "trip", type, commodity).map((s) => [s.account, s.amount.value]);

  it("adds up the transactions whose primary tag it is, whenever they happened", () => {
    // Their whole transactions count, the flight booked the year before included, the tag on
    // one of their postings once; what carries #trip otherwise does not, nor does a planned one.
    expect(shares("expense", "NTD")).toEqual([
      ["Expenses:Lodging", "3000"],
      ["Expenses:Transport", "150"],
      ["Expenses:Travel", "9000"],
    ]);
    expect(shares("income", "NTD")).toEqual([["Income:Refund", "-500"]]);
    expect(shares("expense", "USD")).toEqual([["Expenses:Transport", "2"]]);
  });

  it("lists each side's commodities, the most used first, among those chosen", () => {
    expect(primaryTagCommodities(hueke, "trip", "expense", [])).toEqual(["NTD", "USD"]);
    expect(primaryTagCommodities(hueke, "trip", "income", [])).toEqual(["NTD"]);
    expect(primaryTagCommodities(hueke, "trip", "expense", ["USD"])).toEqual(["USD"]);
    expect(primaryTagCommodities(hueke, "trip", "income", ["USD"])).toEqual([]);
    expect(primaryTagCommodities(hueke, "trip", "expense", ["JPY"])).toEqual([]);
    expect(primaryTagCommodities(hueke, "none", "expense", [])).toEqual([]);
  });
});
