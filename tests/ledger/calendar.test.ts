import { compareValues, type Transaction } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  dailyCounts,
  datesWithTransactions,
  lastDayOf,
  monthGrid,
  percentileRank,
  pickedEnds,
  pickedRange,
  quickTimes,
  rankSize,
  shiftMonth,
  barsBetween,
  spansDays,
  transactionsBetween,
  weekdays,
} from "../../srcs/ledger/calendar";
import { DECLARATIONS, ledger } from "../helpers";

describe("monthGrid", () => {
  it("lays out a month in weeks starting on the ledger's week start", () => {
    // 2026-11-01 is a Sunday.
    const monday = monthGrid("2026-11", "monday");
    expect(monday[0]).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
    expect(monday.at(-1)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    const sunday = monthGrid("2026-11", "sunday");
    expect(sunday[0]?.[0]).toBe("2026-11-01");
    expect(weekdays("sunday")[0]).toBe("sunday");
  });
});

describe("shiftMonth", () => {
  it("crosses years", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});

describe("transactionsBetween a month", () => {
  it("places transactions by their own effective date, not the posting's", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-12 * "Lunch on the card"
    Expenses:Food              300 NTD
    Liabilities:Card          -300 NTD [2026-10-14]

2026-09-30 * "September lunch"
    Expenses:Food              100 NTD
    Assets:Cash               -100 NTD
`);
    expect(described(transactionsBetween(hueke, "2026-10-01", "2026-10-31"))).toEqual({
      "2026-10-12": ["Lunch on the card"],
    });
  });

  it("finds the days of the weeks around the month too", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-30 * "Before"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
`);
    expect(described(transactionsBetween(hueke, "2026-10-26", "2026-12-06"))).toEqual({
      "2026-10-30": ["Before"],
    });
  });

  it("leaves out a transaction over several days, which is on no day of it", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-09-28..2026-10-03 * "Trip"
`);
    expect(described(transactionsBetween(hueke, "2026-09-01", "2026-09-30"))).toEqual({});
    expect(described(transactionsBetween(hueke, "2026-10-01", "2026-10-31"))).toEqual({});
  });

  it("leaves out an event of one day, which is a bar", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-12 "Concert"
2026-10-12 * "Lunch"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
`);
    expect(described(transactionsBetween(hueke, "2026-10-01", "2026-10-31"))).toEqual({
      "2026-10-12": ["Lunch"],
    });
  });
});

describe("barsBetween", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-12 * "Lunch"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
2026-10-12T12:00..2026-10-12T14:00 * "Meeting"
2026-10-12 "Concert"
2026-10 * "October"
2026-09-28..2026-10-03 * "Trip"
2026-10-02..2026-10-05 "Weekend"
2026-11-02..2026-11-04 * "Later trip"
`);
  const bars = (first: string, last: string): [string, number][] =>
    barsBetween(hueke, first, last).map((b) => [b.transaction.description ?? "", b.lane]);

  it("lists what covers several days and the events overlapping the days, by first day, the longer first", () => {
    expect(bars("2026-10-01", "2026-10-31")).toEqual([
      ["Trip", 0],
      ["October", 1],
      ["Weekend", 2],
      ["Meeting", 0],
      ["Concert", 2],
    ]);
  });

  it("puts a bar in the lowest lane free over its days", () => {
    expect(bars("2026-10-04", "2026-10-31")).toEqual([
      ["October", 0],
      ["Weekend", 1],
      ["Meeting", 1],
      ["Concert", 2],
    ]);
  });

  it("lays out lanes for the days asked alone, such as one week", () => {
    expect(bars("2026-10-12", "2026-10-18")).toEqual([
      ["October", 0],
      ["Meeting", 1],
      ["Concert", 2],
    ]);
  });

  it("counts a time within one day as one day, a bar only when it is an event", () => {
    const meeting = hueke.transactions.find((t) => t.description === "Meeting");
    expect(meeting && spansDays(meeting)).toBe(false);
    expect(
      described(transactionsBetween(hueke, "2026-10-01", "2026-10-31"))["2026-10-12"]?.sort(),
    ).toEqual(["Lunch"]);
  });
});

describe("dailyCounts", () => {
  it("counts the transactions of one day each, not those over several days", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-11-02 * "Lunch"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
2026-11-02 * "Dinner"
    Expenses:Food     200 NTD
    Assets:Cash      -200 NTD
2026-11-03..2026-11-05 * "Trip"
2026-11-02 "Concert"
`);
    expect(Object.fromEntries(dailyCounts(hueke))).toEqual({ "2026-11-02": 2 });
  });
});

describe("percentileRank", () => {
  it("ranks a count among the days, ties counted half", () => {
    const rank = percentileRank([1, 1, 2, 3], (a, b) => a - b);
    expect(rank(1)).toBe(25);
    expect(rank(2)).toBe(62.5);
    expect(rank(3)).toBe(87.5);
    expect(rankSize(rank(1))).toBe(2);
    expect(rankSize(rank(2))).toBe(3);
    expect(rankSize(rank(3))).toBe(4);
  });

  it("gives every day the middle size when all days are as busy", () => {
    const rank = percentileRank([1, 1, 1], (a, b) => a - b);
    expect(rank(1)).toBe(50);
    expect(rankSize(rank(1))).toBe(3);
  });

  it("ranks decimal strings by the comparison given, without turning them into numbers", () => {
    const rank = percentileRank(["0.1", "10", "2.5", "1000/3"], compareValues);
    expect(rank("0.1")).toBe(12.5);
    expect(rank("2.5")).toBe(37.5);
    expect(rank("10")).toBe(62.5);
    expect(rank("1000/3")).toBe(87.5);
  });

  it("puts the quietest of many days in the smallest size", () => {
    const rank = percentileRank([1, 2, 3, 4, 5, 6, 7, 8], (a, b) => a - b);
    expect(rankSize(rank(1))).toBe(1);
    expect(rankSize(rank(8))).toBe(4);
  });
});

function described(days: Map<string, Transaction[]>): Record<string, (string | undefined)[]> {
  return Object.fromEntries([...days].map(([day, list]) => [day, list.map((t) => t.description)]));
}

describe("planned transactions", () => {
  it("are on their days with those that occurred; cancelled ones are not", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-11-02 * "Lunch"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
2026-11-03 ! "Rent"
    Expenses:Rent    9000 NTD
    Assets:Cash     -9000 NTD
2026-11-04 # "Concert"
    Expenses:Fun      800 NTD
    Assets:Cash      -800 NTD
`);
    expect(described(transactionsBetween(hueke, "2026-11-01", "2026-11-30"))).toEqual({
      "2026-11-02": ["Lunch"],
      "2026-11-03": ["Rent"],
    });
  });
});

describe("datesWithTransactions", () => {
  it("has the days, months and years of transactions of one day", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-11-02 * "Lunch"
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
2027-01..2027-03 * "Quarter"
`);
    expect([...datesWithTransactions(hueke)].sort()).toEqual(["2026", "2026-11", "2026-11-02"]);
  });
});

describe("lastDayOf", () => {
  it("is the last day of a year, a month, a day or an interval", () => {
    expect(lastDayOf("2026")).toBe("2026-12-31");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(lastDayOf("2026-10-03")).toBe("2026-10-03");
    expect(lastDayOf("2026-09..2026-10")).toBe("2026-10-31");
  });

  it("is none for a text that is no time", () => {
    expect(lastDayOf("someday")).toBeUndefined();
  });
});

describe("pickedEnds", () => {
  it("reads the times a date picker writes, as two ends of one precision", () => {
    expect(pickedEnds("2026-10")).toEqual(["2026-10", "2026-10"]);
    expect(pickedEnds(" 2026-10-03..2026-10-12 ")).toEqual(["2026-10-03", "2026-10-12"]);
    expect(pickedEnds("2025..2026")).toEqual(["2025", "2026"]);
  });

  it("leaves other text to Core", () => {
    expect(pickedEnds("2026-W05")).toBeUndefined();
    expect(pickedEnds("2026-10..2026-11-02")).toBeUndefined();
    expect(pickedEnds("2026-13")).toBeUndefined();
    expect(pickedEnds("2026-10..")).toBeUndefined();
    expect(pickedEnds("")).toBeUndefined();
  });
});

describe("pickedRange", () => {
  it("writes two picks as a period, the earlier first, one time when they are the same", () => {
    expect(pickedRange("2026-10-12", "2026-10-03")).toBe("2026-10-03..2026-10-12");
    expect(pickedRange("2026-10", "2026-12")).toBe("2026-10..2026-12");
    expect(pickedRange("2026", "2026")).toBe("2026");
  });
});

describe("quickTimes", () => {
  it("offers today, this week as Core numbers it, this month, last month and this year", () => {
    const hueke = ledger(DECLARATIONS);
    expect(quickTimes(hueke, "2026-01-05").map((q) => [q.key, q.value])).toEqual([
      ["today", "2026-01-05"],
      ["thisWeek", "2026-W02"],
      ["thisMonth", "2026-01"],
      ["lastMonth", "2025-12"],
      ["thisYear", "2026"],
    ]);
  });
});
