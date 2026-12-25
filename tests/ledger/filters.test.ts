import { balance } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  filtered,
  filtersFrom,
  hasConditions,
  inCommodities,
  checkTime,
  isSet,
  lines,
  NO_FILTERS,
  onlyConditions,
  queryFeed,
  timeCondition,
  withoutCondition,
  withTime,
  type Filters,
} from "../../srcs/ledger/filters";
import type { FeedItem } from "../../srcs/ledger/timeline";
import { DECLARATIONS, ledger } from "../helpers";

const hueke = ledger(`${DECLARATIONS}
2026-09-30 * "September lunch" @NAT #trip
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD

2026-10-12 * "October lunch" @AMY
    Expenses:Food     200 NTD
    Assets:Cash      -200 NTD
`);

const food = (f: typeof NO_FILTERS): unknown =>
  balance(hueke, filtered(hueke, f)).find((r) => r.account === "Expenses:Food")?.amounts;

describe("filtered", () => {
  it("applies no filter when every field is empty", () => {
    expect(food(NO_FILTERS)).toEqual([{ value: "300", commodity: "NTD" }]);
  });

  it("filters by period, entity and tag", () => {
    expect(food({ ...NO_FILTERS, period: "2026-10" })).toEqual([
      { value: "200", commodity: "NTD" },
    ]);
    expect(food({ ...NO_FILTERS, who: "NAT, BOB" })).toEqual([{ value: "100", commodity: "NTD" }]);
    expect(food({ ...NO_FILTERS, tag: "tag:trip" })).toEqual([{ value: "100", commodity: "NTD" }]);
  });

  it("lists the filters' own accounts when given none", () => {
    const rows = balance(hueke, filtered(hueke, { ...NO_FILTERS, accounts: "Assets" }));
    expect(rows.map((r) => r.account)).toEqual(["Assets", "Assets:Cash"]);
  });

  it("throws on time text the API cannot read", () => {
    expect(() => filtered(hueke, { ...NO_FILTERS, period: "October" })).toThrow();
  });
});

describe("filtersFrom", () => {
  it("keeps known fields and drops the rest", () => {
    expect(filtersFrom({ period: "2026-10", axis: "sideways", all: true, extra: 1 })).toEqual({
      ...NO_FILTERS,
      period: "2026-10",
      all: true,
    });
    expect(filtersFrom(null)).toEqual(NO_FILTERS);
  });
});

describe("conditions", () => {
  it("reads the time as a date as of which, or a period", () => {
    expect(timeCondition({ ...NO_FILTERS, at: "2026-10-31" })).toEqual({
      ranged: false,
      text: "2026-10-31",
    });
    expect(timeCondition({ ...NO_FILTERS, period: "2026-10..2026-12" })).toEqual({
      ranged: true,
      text: "2026-10..2026-12",
    });
    expect(timeCondition(NO_FILTERS)).toEqual({ ranged: false, text: "" });
  });

  it("writes the time back as `at` or `period`", () => {
    const f = { ...NO_FILTERS, at: "2026-01-01" };
    expect(withTime(f, { ranged: true, text: " 2026-10..2026-12 " })).toMatchObject({
      at: "",
      period: "2026-10..2026-12",
    });
    expect(withTime(f, { ranged: false, text: "2026-10-31" })).toMatchObject({
      at: "2026-10-31",
      period: "",
    });
  });

  it("counts what a time finds alone, on the axis chosen, as Core reads it", () => {
    expect(checkTime(hueke, { ranged: true, text: "2026-10" }, "")).toEqual({ ok: true, count: 1 });
    expect(checkTime(hueke, { ranged: false, text: "2026-10" }, "")).toEqual({
      ok: true,
      count: 2,
    });
    expect(checkTime(hueke, { ranged: true, text: "2026-09..2026-10" }, "accounting")).toEqual({
      ok: true,
      count: 2,
    });
    expect(checkTime(hueke, { ranged: true, text: " " }, "")).toBeUndefined();
  });

  it("gives Core's message for a time it cannot read", () => {
    const check = checkTime(hueke, { ranged: true, text: "2026-13" }, "");
    expect(check?.ok).toBe(false);
    expect(check?.ok === false && check.message).toContain("parse.invalid-time");
    expect(checkTime(hueke, { ranged: false, text: "2026-10-12T09:30" }, "")).toMatchObject({
      ok: false,
    });
  });

  it("keeps or clears conditions as a whole", () => {
    const f = { ...NO_FILTERS, accounts: "Assets", period: "2026-10", at: "x", names: true };
    expect(onlyConditions(f, ["time"])).toEqual({ ...NO_FILTERS, period: "2026-10", at: "x" });
    expect(withoutCondition(f, "time")).toEqual({ ...f, period: "", at: "" });
  });

  it("counts what narrows a listing, not how it is shown", () => {
    expect(hasConditions(NO_FILTERS)).toBe(false);
    expect(hasConditions({ ...NO_FILTERS, all: true, names: true })).toBe(false);
    expect(hasConditions({ ...NO_FILTERS, commodity: "USD" })).toBe(true);
    expect(hasConditions({ ...NO_FILTERS, axis: "accounting" })).toBe(true);
  });
});

describe("inCommodities", () => {
  it("keeps every commodity when none is chosen, else those listed", () => {
    expect(inCommodities(NO_FILTERS)("USD")).toBe(true);
    const chosen = inCommodities({ ...NO_FILTERS, commodity: "NTD, USD" });
    expect([chosen("NTD"), chosen("USD"), chosen("JPY")]).toEqual([true, true, false]);
  });
});

describe("the breakdown condition", () => {
  const shop = ledger(`${DECLARATIONS}
2026-10-01 * "Lunch"
    Expenses:Food     140 NTD
        - Rice, large  = 60 NTD
        - Soup  = 80 NTD
    Assets:Cash

2026-10-02 * "Dinner"
    Expenses:Food     90 NTD
        - Soup  = 90 NTD
    Assets:Cash
`);
  const names = (f: typeof NO_FILTERS): string[] =>
    filtered(shop, f)
      .breakdownLines()
      .map((r) => r.line.name);

  it("takes one name per line, so a name may hold a comma", () => {
    expect(lines(" Rice, large \n\nSoup")).toEqual(["Rice, large", "Soup"]);
    expect(names({ ...NO_FILTERS, breakdown: "Rice, large" })).toEqual(["Rice, large"]);
    expect(names({ ...NO_FILTERS, breakdown: "Rice, large\nSoup" })).toEqual([
      "Rice, large",
      "Soup",
      "Soup",
    ]);
  });

  it("narrows what is listed, with the other conditions", () => {
    expect(hasConditions({ ...NO_FILTERS, breakdown: "Soup" })).toBe(true);
    expect(names({ ...NO_FILTERS, breakdown: "Soup", period: "2026-10-02" })).toEqual(["Soup"]);
    expect(filtersFrom({ breakdown: "Soup" }).breakdown).toBe("Soup");
  });
});

describe("queryFeed", () => {
  const trip = ledger(`${DECLARATIONS}
entity NAT

2026-10-11 * "Lunch" @NAT
    Expenses:Food                   600 NTD
    Assets:Receivable:lunch-1011    400 NTD @NAT
    Assets:Cash                   -1000 NTD

2026-10-15 * "NAT pays back"
    Bank:Checking                   400 NTD
    Assets:Receivable:lunch-1011   -400 NTD

2026-10-16 * "Hotel" @NAT #travel
    Expenses:Lodging     3000 NTD
    Assets:Cash

2026-10-17 * "Groceries"
    Expenses:Food         400 NTD
    Expenses:Snacks       120 NTD  #travel
    Assets:Cash

2026-10-13 * %t_taxi "Taxi"
    Expenses:Transport    100 USD
    Assets:Cash

2026-10-18 * "Taxi refunded" #refund:t_taxi
    Assets:Cash           100 USD
    Expenses:Transport
`);
  /** A feed as text: a transaction by its description, a posting by its account. */
  const shown = (items: readonly FeedItem[]): string[] =>
    items.map((x) =>
      x.kind === "transaction"
        ? `transaction ${x.transaction.description ?? ""}`
        : `posting ${x.row.posting.account}`,
    );
  const feed = (f: Partial<typeof NO_FILTERS>): string[] =>
    shown(queryFeed(trip, { ...NO_FILTERS, ...f }));

  it("shows a transaction that names the entity as one entry, other postings on their own", () => {
    expect(feed({ who: "NAT" })).toEqual([
      "transaction Lunch",
      "posting Assets:Receivable:lunch-1011",
      "transaction Hotel",
    ]);
  });

  it("shows a transaction that carries the tag as one entry, a tagged posting on its own", () => {
    expect(feed({ tag: "tag:travel" })).toEqual(["transaction Hotel", "posting Expenses:Snacks"]);
    expect(feed({ tag: "refund:t_taxi" })).toEqual(["transaction Taxi refunded"]);
  });

  it("needs a transaction to carry both the entity and the tag chosen to be one entry", () => {
    expect(feed({ who: "NAT", tag: "#travel" })).toEqual(["transaction Hotel"]);
  });

  it("lists whole transactions under time or commodity alone", () => {
    expect(feed({ period: "2026-10-17..2026-10-18" })).toEqual([
      "transaction Groceries",
      "transaction Taxi refunded",
    ]);
    expect(feed({ commodity: "USD" })).toEqual(["transaction Taxi", "transaction Taxi refunded"]);
  });

  it("lists postings under accounts, dated on the axis", () => {
    const items = queryFeed(trip, { ...NO_FILTERS, accounts: "Expenses:Food, Expenses:Snacks" });
    expect(shown(items)).toEqual([
      "posting Expenses:Food",
      "posting Expenses:Food",
      "posting Expenses:Snacks",
    ]);
    expect(items.map((x) => x.date)).toEqual(["2026-10-11", "2026-10-17", "2026-10-17"]);
  });

  it("starts from the other conditions too", () => {
    expect(feed({ who: "NAT", period: "2026-10-12..2026-10-31" })).toEqual([
      "posting Assets:Receivable:lunch-1011",
      "transaction Hotel",
    ]);
  });
});

describe("the tag condition and primary tags", () => {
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

2026-10-04 * "Gift"
    Expenses:Food         7 NTD  #trip
    Assets:Cash

2026-10-05 * "Museum" ^museum
    Expenses:Fun         30 NTD
    Assets:Cash
`);
  const tagged = (f: typeof NO_FILTERS): unknown =>
    balance(trip, filtered(trip, f)).find((r) => r.account === "Expenses")?.amounts;

  it("also matches the transactions whose primary tag has the tag's name", () => {
    expect(tagged({ ...NO_FILTERS, tag: "tag:trip" })).toEqual([
      { value: "177", commodity: "NTD" },
    ]);
    expect(tagged({ ...NO_FILTERS, tag: "tag:trip, tag:museum" })).toEqual([
      { value: "207", commodity: "NTD" },
    ]);
  });

  it("keeps the other conditions", () => {
    expect(tagged({ ...NO_FILTERS, tag: "tag:trip", period: "2026-10-01..2026-10-02" })).toEqual([
      { value: "150", commodity: "NTD" },
    ]);
    expect(tagged({ ...NO_FILTERS, tag: "tag:trip", accounts: "Expenses:Fun" })).toBeUndefined();
  });

  it("lists a transaction with the primary tag as one entry, with all its postings", () => {
    const entries = queryFeed(trip, { ...NO_FILTERS, tag: "tag:trip" }).map((x) =>
      x.kind === "transaction"
        ? `${x.transaction.description ?? ""} (transaction)`
        : `${x.row.transaction.description ?? ""} ${x.row.posting.account}`,
    );
    expect(entries).toEqual([
      "Flight (transaction)",
      "Hotel (transaction)",
      "Snack (transaction)",
      "Gift Expenses:Food",
    ]);
  });

  it("does not match primary tags for a tag of another scope", () => {
    expect(tagged({ ...NO_FILTERS, tag: "shared:trip" })).toBeUndefined();
  });
});

describe("the involves condition", () => {
  const fx = ledger(`${DECLARATIONS}
commodity JPY
    precision 0

2026-10-01 * "Exchange"
    Assets:Cash  -2600 NTD
    Assets:Yen   12000 JPY @@ 2600 NTD

2026-10-02 * "Ramen"
    Expenses:Food  1200 JPY
    Assets:Yen

2026-10-03 * "Lunch"
    Expenses:Food  150 NTD
    Assets:Cash
`);
  const listed = (f: typeof NO_FILTERS): string[] =>
    [...filtered(fx, f)].map((tx) => tx.description ?? "");

  it("keeps only the transactions with every commodity chosen", () => {
    expect(listed({ ...NO_FILTERS, commodity: "NTD, JPY", involves: true })).toEqual(["Exchange"]);
  });

  it("is set only with commodities, and goes with them", () => {
    const both = { ...NO_FILTERS, commodity: "NTD, JPY", involves: true };
    expect(isSet(both, "involves")).toBe(true);
    expect(isSet({ ...NO_FILTERS, involves: true }, "involves")).toBe(false);
    expect(withoutCondition(both, "commodity")).toEqual(NO_FILTERS);
  });

  it("leaves the commodities to be shown alone without it", () => {
    expect(listed({ ...NO_FILTERS, commodity: "NTD, JPY" })).toEqual([
      "Exchange",
      "Ramen",
      "Lunch",
    ]);
  });
});

describe("queryFeed on the accounting axis", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-03=2026-09 * "September rent" @landlord
    Expenses:Rent       9000 NTD
    Assets:Cash

2026-10-05 * "Lunch" @landlord
    Expenses:Food        120 NTD
    Assets:Cash
`);
  const dated = (axis: Filters["axis"]): [string, string][] =>
    queryFeed(hueke, { ...NO_FILTERS, who: "landlord", axis }).map((x) => [
      x.kind === "transaction" ? (x.transaction.description ?? "") : x.row.posting.account,
      x.date,
    ]);

  it("dates a whole transaction by its accounting time", () => {
    expect(dated("accounting")).toEqual([
      ["September rent", "2026-09"],
      ["Lunch", "2026-10-05"],
    ]);
  });

  it("dates it by its effective time on the other axes", () => {
    expect(dated("txn-effective")).toEqual([
      ["September rent", "2026-10-03"],
      ["Lunch", "2026-10-05"],
    ]);
    expect(dated("")).toEqual(dated("txn-effective"));
  });
});

describe("queryFeed with events", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-10..2026-10-13 %trip "Trip" @NAT #travel

2026-10-10 * "Bus" #travel
    Expenses:Transport     100 NTD
    Assets:Cash           -100 NTD

2026-10-11 "Camp" ^travel

2026-10-12 "Concert"
`);
  const listed = (f: typeof NO_FILTERS): string[] =>
    queryFeed(hueke, f).map((x) =>
      x.kind === "transaction"
        ? (x.transaction.description ?? "")
        : `${x.row.transaction.description ?? ""}/${x.row.posting.account}`,
    );

  it("lists an event that carries the tag or has it as its primary tag, first on its day", () => {
    expect(listed({ ...NO_FILTERS, tag: "tag:travel" })).toEqual(["Trip", "Bus", "Camp"]);
  });

  it("lists an event that names the entity, or falls in the time", () => {
    expect(listed({ ...NO_FILTERS, who: "NAT" })).toEqual(["Trip"]);
    expect(listed({ ...NO_FILTERS, period: "2026-10-12" })).toEqual(["Concert"]);
  });

  it("leaves events out under accounts, commodities or breakdown names", () => {
    expect(listed({ ...NO_FILTERS, tag: "tag:travel", accounts: "Expenses" })).toEqual([
      "Bus/Expenses:Transport",
    ]);
    expect(listed({ ...NO_FILTERS, tag: "tag:travel", commodity: "NTD" })).toEqual(["Bus"]);
  });
});

describe("queryFeed with an event of a week", () => {
  it("puts the event, and those after it, by the day the week starts on", () => {
    const weekly = ledger(`${DECLARATIONS}
2026-W40 "Fair week" #trip

2026-10-30 "Party" #trip

2026-11-20 * "Lunch" #trip
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD
`);
    const found = queryFeed(weekly, { ...NO_FILTERS, tag: "tag:trip" });
    expect(found.map((x) => (x.kind === "transaction" ? x.transaction.description : ""))).toEqual([
      "Fair week",
      "Party",
      "Lunch",
    ]);
  });
});
