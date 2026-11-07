import { query } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import type { Bucket } from "@hueke/hueke";
import { periodOf, periodsBetween, periodStart } from "../../srcs/ledger/dashboard";
import {
  cumulative,
  dailySums,
  mostUsedCommodity,
  netWorth,
  sumsByPeriod,
} from "../../srcs/ledger/trend";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-08-20 * "Opening"
    Bank:Checking      10000 NTD
    Equity:Opening

2026-10-05 * "Card"
    Expenses:Food        300 NTD
    Liabilities:Card

2026-10-20 * "Lent"
    Assets:Receivable:lunch-1020     500 NTD
    Bank:Checking

2026-11-10 * "Salary"
    Bank:Checking       2000 NTD
    Income:Salary
`);

describe("cumulative and sumsByPeriod", () => {
  it("gives the balance at the end of each period, what came before included", () => {
    const postings = query(hueke).accounts("Bank:Checking").postings();
    const sums = sumsByPeriod(hueke, postings, "effective", "month", "NTD");
    expect(Object.fromEntries(sums)).toEqual({
      "2026-08": "10000",
      "2026-10": "-500",
      "2026-11": "2000",
    });
    const periods = periodsBetween(hueke, "month", "2026-09-01", "2026-12-01");
    expect(periods.map((p) => p.label)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(cumulative(sums, periods)).toEqual(["10000", "9500", "11500", "11500"]);
  });
});

describe("dailySums", () => {
  it("adds up one commodity's postings by the day each is on, in date order", () => {
    const daily = ledger(`${DECLARATIONS}
2026-10-05T10:00 * "Lunch"
    Expenses:Food        120 NTD
    Bank:Checking

2026-10-03 * "Breakfast"
    Expenses:Food         60 NTD
    Bank:Checking

2026-10-05T19:30 * "Dinner"
    Expenses:Food        200 NTD
    Bank:Checking

2026-10-05 * "Snack abroad"
    Expenses:Food          3 USD
    Bank:Checking

2026-10-07 * "Refund"
    Bank:Checking         60 NTD
    Expenses:Food
`);
    const postings = query(daily).accounts("Expenses:Food").postings();
    expect([...dailySums(daily, postings, "effective", "NTD")]).toEqual([
      ["2026-10-03", "60"],
      ["2026-10-05", "320"],
      ["2026-10-07", "-60"],
    ]);
  });
});

describe("netWorth", () => {
  it("adds up assets and liabilities, receivables included, without equity", () => {
    const periods = periodsBetween(hueke, "month", "2026-09-01", "2026-11-30");
    expect(netWorth(hueke, "month", periods, "NTD")).toEqual({
      assets: ["10000", "10000", "12000"],
      liabilities: ["0", "-300", "-300"],
      net: ["10000", "9700", "11700"],
    });
  });
});

describe("mostUsedCommodity", () => {
  it("picks the commodity most postings are in, by name on a tie", () => {
    expect(mostUsedCommodity(query(hueke).postings())).toBe("NTD");
    expect(mostUsedCommodity([])).toBeUndefined();
  });
});

describe("periodStart", () => {
  it("gives the first day of each length of period", () => {
    const start = (bucket: Bucket, date: string): string =>
      periodStart(hueke, bucket, periodOf(hueke, bucket, date));
    expect(start("month", "2026-02-10")).toBe("2026-02-01");
    expect(start("quarter", "2026-11-15")).toBe("2026-10-01");
    expect(start("year", "2026-05-01")).toBe("2026-01-01");
    // 2026-11-04 is a Wednesday; the ledger's weeks start on Monday by default.
    expect(start("week", "2026-11-04")).toBe("2026-11-02");
  });
});
