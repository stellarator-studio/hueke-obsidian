import { describe, expect, it } from "vitest";
import { isPrimaryTag, tagList, tagsByUse, tagTarget } from "../../srcs/ledger/tags";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-10-11 * "Hotel" #travel
    Expenses:Lodging     3000 NTD
    Assets:Cash

2026-10-12 * "Groceries"
    Expenses:Food         400 NTD
    Expenses:Snacks       120 NTD  #travel
    Assets:Cash

2026-10-13 * %t_taxi "Taxi"
    Expenses:Transport    100 NTD
    Assets:Cash

2026-10-14 * "Taxi refunded" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport
`);

describe("tags", () => {
  it("lists the tags written on transactions and postings, by key", () => {
    expect(tagList(hueke)).toEqual([
      { key: "refund:t_taxi", text: "#refund:t_taxi", primary: false },
      { key: "tag:travel", text: "#travel", primary: false },
    ]);
  });

  it("lists the tags of an event, which has no postings", () => {
    const event = ledger(`${DECLARATIONS}
2026-10-10..2026-10-13 %trip "Trip" #holiday
`);
    expect(tagList(event)).toEqual([{ key: "tag:holiday", text: "#holiday", primary: false }]);
  });
});

describe("primary tags among the tags", () => {
  const trip = ledger(`${DECLARATIONS}
2026-10-01 * "Flight" ^trip
    Expenses:Transport  100 NTD
    Assets:Cash

2026-10-02 * "Hotel" ^trip #trip
    Expenses:Lodging     50 NTD
    Assets:Cash

2026-10-03 * "Snack" #trip
    Expenses:Food        20 NTD
    Assets:Cash

2026-10-04 * "Museum" ^museum
    Expenses:Fun         30 NTD
    Assets:Cash
`);

  it("lists a primary tag as the plain tag of its name, marked", () => {
    expect(tagList(trip)).toEqual([
      { key: "tag:museum", text: "#museum", primary: true },
      { key: "tag:trip", text: "#trip", primary: true },
    ]);
  });

  it("tells a primary tag from a tag only ever written as a tag", () => {
    expect(isPrimaryTag(trip, "tag:trip")).toBe(true);
    expect(isPrimaryTag(trip, "tag:museum")).toBe(true);
    expect(isPrimaryTag(trip, "tag:food")).toBe(false);
  });

  it("counts a transaction's primary tag once with its tags", () => {
    expect(tagsByUse(trip).map((x) => [x.key, x.count])).toEqual([
      ["tag:trip", 3],
      ["tag:museum", 1],
    ]);
  });
});

describe("tagsByUse", () => {
  it("orders tags by the transactions that carry them, then by key", () => {
    expect(tagsByUse(hueke).map((x) => [x.key, x.count])).toEqual([
      ["tag:travel", 2],
      ["refund:t_taxi", 1],
    ]);
  });
});

describe("tagsByUse, counting what is written", () => {
  it("counts a transaction's tag once, each posting's own tags again, and planned ones", () => {
    const written = ledger(`${DECLARATIONS}
2026-10-11 * "Trip" #travel
    Expenses:Lodging     3000 NTD  #travel
    Expenses:Food         300 NTD  #food
    Assets:Cash

2026-12-01 ! "Next trip" #travel
    Expenses:Lodging     5000 NTD
    Assets:Cash
`);
    // #travel: the trip, its lodging posting that writes it again, and the next trip.
    expect(tagsByUse(written).map((x) => [x.key, x.count])).toEqual([
      ["tag:travel", 3],
      ["tag:food", 1],
    ]);
  });
});

describe("tagsByUse and generated transactions", () => {
  it("does not count what Core generates, such as a pad's system tag", () => {
    const padded = ledger(`${DECLARATIONS}
2026-10-11 * "Lunch" #food
    Expenses:Food     300 NTD
    Bank:Checking

2026-10-25 balance Bank:Checking 0 NTD pad -> Expenses:ReconcileDiff
`);
    expect(padded.transactions.some((tx) => tx.origin === undefined)).toBe(true);
    // The pad's tag is listed, as its transaction can be looked up, but nobody wrote it.
    expect(tagsByUse(padded).map((x) => [x.key, x.count])).toEqual([
      ["tag:food", 1],
      ["system:balance", 0],
    ]);
  });
});

describe("counting markings and tagTarget", () => {
  const marked = ledger(`${DECLARATIONS}
2026-09-30 * %travel "Trip budget"
    Expenses:Travel     100 NTD
    Assets:Cash

2026-10-11 * "Hotel" #travel
    Expenses:Lodging     3000 NTD
    Assets:Cash

2026-11-02 * "Snacks"
    Expenses:Food       120 NTD  #travel
    Assets:Cash
`);

  it("counts the markings on transactions and on postings", () => {
    expect(tagsByUse(marked).find((x) => x.key === "tag:travel")?.count).toBe(2);
  });

  it("finds the record that defines a tag's anchor, and none for a plain tag", () => {
    const target = tagTarget(marked, "tag:travel");
    expect(marked.transactions.find((tx) => tx.id === target)?.description).toBe("Trip budget");
    expect(tagTarget(marked, "tag:nothing")).toBeUndefined();
  });
});

describe("tagTarget with primary tags", () => {
  it("finds the record a primary tag names, when no tag names it", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-10..2026-10-13 %trip "Trip"

2026-10-10 * "Hotel" ^trip
    Expenses:Lodging       3,000 NTD
    Assets:Cash           -3,000 NTD
`);
    expect(tagTarget(hueke, "tag:trip")).toBe("trip");
  });
});
