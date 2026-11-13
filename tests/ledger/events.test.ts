import { describe, expect, it } from "vitest";
import { daysCovered, definedAnchor, isEvent, membersOf } from "../../srcs/ledger/events";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
account-root Expenses expense
account-root Income income

2026-10-10..2026-10-13 %trip "Trip" #travel

2026-10-09 * "Train tickets" #trip
    Expenses:Transport     1,200 NTD
    Assets:Cash           -1,200 NTD

2026-10-11 * "Dinner"
    Expenses:Food            800 NTD #trip
    Expenses:Food            300 NTD
    Assets:Cash           -1,100 NTD

2026-10-12 * "Souvenir" #trip
    Expenses:Gifts            20 USD
    Assets:Cash              -20 USD

2026-10-20 * "Ticket refund" #trip
    Income:Refunds          -200 NTD
    Assets:Cash              200 NTD

2026-10-12 ! "Planned taxi" #trip
    Expenses:Transport       500 NTD
    Assets:Cash             -500 NTD

2026-10-14 "Day off"
`);

const named = (description: string) => {
  const tx = hueke.transactions.find((x) => x.description === description);
  if (!tx) throw new Error(description);
  return tx;
};

describe("isEvent", () => {
  it("is a transaction with no postings", () => {
    expect(isEvent(named("Trip"))).toBe(true);
    expect(isEvent(named("Dinner"))).toBe(false);
  });
});

describe("definedAnchor", () => {
  it("is the anchor the transaction defines, none for a generated ID", () => {
    expect(definedAnchor(named("Trip"))).toBe("trip");
    expect(definedAnchor(named("Day off"))).toBeUndefined();
  });
});

describe("daysCovered", () => {
  it("counts the first and last days, across months", () => {
    expect(daysCovered("2026-10-10", "2026-10-13")).toBe(4);
    expect(daysCovered("2026-10-14", "2026-10-14")).toBe(1);
    expect(daysCovered("2026-02-27", "2026-03-02")).toBe(4);
  });
});

describe("membersOf", () => {
  it("counts the occurred transactions carrying the tag, on them or on a posting", () => {
    expect(membersOf(hueke, "tag:trip").count).toBe(4);
    expect(membersOf(hueke, "tag:trip").tagged.count).toBe(4);
    expect(membersOf(hueke, "tag:trip").primary).toEqual({ count: 0, totals: [] });
  });

  it("adds up the matched postings by account type and commodity, expense first", () => {
    expect(membersOf(hueke, "tag:trip").tagged.totals).toEqual([
      {
        type: "expense",
        account: "Expenses:Food",
        amounts: [
          { value: "2000", commodity: "NTD" },
          { value: "20", commodity: "USD" },
        ],
      },
      { type: "income", account: "Income:Refunds", amounts: [{ value: "-200", commodity: "NTD" }] },
    ]);
  });

  it("has no members for a tag no record carries", () => {
    expect(membersOf(hueke, "tag:nothing")).toEqual({
      count: 0,
      primary: { count: 0, totals: [] },
      tagged: { count: 0, totals: [] },
    });
  });
});

describe("membersOf with primary tags", () => {
  const trip = ledger(`${DECLARATIONS}
account-root Expenses expense

2026-10-10..2026-10-13 %trip "Trip" #travel

2026-10-10 * "Hotel" ^trip
    Expenses:Lodging       3,000 NTD
    Expenses:Fees             30 NTD
    Assets:Cash           -3,030 NTD

2026-10-11 * "Lunch" #trip
    Expenses:Food            200 NTD
    Assets:Cash             -200 NTD

2026-10-12 * "Taxi" ^trip
    Expenses:Transport       100 NTD #trip
    Assets:Cash             -100 NTD
`);

  it("counts the transactions whose primary tag it is apart, with all their postings", () => {
    const members = membersOf(trip, "tag:trip");
    expect(members.count).toBe(3);
    expect(members.primary.count).toBe(2);
    expect(members.primary.totals).toEqual([
      { type: "expense", account: "Expenses:Fees", amounts: [{ value: "3130", commodity: "NTD" }] },
    ]);
  });

  it("leaves out of the tagged members what has the tag as its primary tag", () => {
    // The taxi's posting carries #trip too, but its transaction is a primary member already.
    const members = membersOf(trip, "tag:trip");
    expect(members.tagged.count).toBe(1);
    expect(members.tagged.totals).toEqual([
      { type: "expense", account: "Expenses:Food", amounts: [{ value: "200", commodity: "NTD" }] },
    ]);
  });
});

describe("membersOf with a member without postings", () => {
  it("counts it beside the transactions whose primary tag it is", () => {
    const trip = ledger(`${DECLARATIONS}
2026-10-10..2026-10-13 %trip "Trip"
2026-10-11 "Museum day" #trip
2026-10-11 * "Lunch" ^trip
    Expenses:Food            200 NTD
    Assets:Cash             -200 NTD
`);
    expect(membersOf(trip, "tag:trip").count).toBe(2);
  });
});
