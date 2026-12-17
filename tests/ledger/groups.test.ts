import { check, Hueke, parse, query } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  groupOf,
  groupDays,
  groupOfTag,
  groupRowDiagnostics,
  groupRowsByTime,
  isGroupModule,
  pairedConverted,
  pairedPostings,
  shownTransaction,
  withPayment,
} from "../../srcs/ledger/groups";
import { barsBetween, transactionsBetween } from "../../srcs/ledger/calendar";
import { linkedSubject, subjectRecords, withoutPair } from "../../srcs/ledger/linked";
import { definedAnchor, isWrittenId, membersOf } from "../../srcs/ledger/events";
import {
  keyOfPrimary,
  primaryOfKey,
  tagKey,
  tagList,
  tagsByUse,
  taggedOrPrimary,
  tagTarget,
} from "../../srcs/ledger/tags";
import { feed } from "../../srcs/ledger/timeline";
import { entitiesByUse } from "../../srcs/ledger/entities";
import { postingRows } from "../../srcs/ledger/rows";
import { dailySums } from "../../srcs/ledger/trend";

const MAIN = `option timezone Asia/Taipei
account-root Shared shared
account Shared:trip
    source trip.hueke as tokyo
    self @ME
    map Expenses -> Expenses:Travel
    map Pay -> Assets:Cash

2026-10-21 * "Lunch"
    Expenses:Food   180 NTD
    Assets:Cash
`;

const GROUP = `module shared "Tokyo"
    share @ME 1
    share @AMY 1
account-root Pay asset

2026-10-20 * %dinner "Dinner"
    Expenses:Food   1000 NTD
    Pay:Card       -1000 NTD @ME
`;

function ledgerOf(files: Readonly<Record<string, string>>): Hueke {
  const hueke = new Hueke();
  for (const [path, text] of Object.entries(files)) hueke.load(path, parse(path, text));
  hueke.init("main.hueke");
  return hueke;
}

describe("groupOf", () => {
  it("finds the group ledger of a converted transaction, and none for others", () => {
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": GROUP });
    const [dinner, lunch] = hueke.transactions;
    expect(dinner?.id).toBe("shared:tokyo:dinner");
    expect(dinner && groupOf(hueke, dinner)?.name).toBe("tokyo");
    expect(lunch && groupOf(hueke, lunch)).toBeUndefined();
  });
});

describe("isWrittenId and definedAnchor", () => {
  it("is true for anchors written on records, and false for numbered IDs", () => {
    const taxi = `${GROUP}
2026-10-22 * "Taxi"
    Expenses:Taxi   600 NTD
    Pay:Card       -600 NTD @ME
`;
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": taxi });
    const ids = hueke.transactions.map((x) => x.id);
    expect(ids).toEqual(["shared:tokyo:dinner", "~1", "shared:tokyo:~1"]);
    expect(ids.map(isWrittenId)).toEqual([true, false, false]);
    expect(hueke.transactions.map(definedAnchor)).toEqual([
      "shared:tokyo:dinner",
      undefined,
      undefined,
    ]);
    const posting = hueke.transactions[2]?.postings[0]?.id ?? "";
    expect(posting.startsWith("shared:tokyo:~1.")).toBe(true);
    expect(isWrittenId(posting)).toBe(false);
  });

  it("is false for the number of a posting whose transaction has an anchor", () => {
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((x) => x.id === "shared:tokyo:dinner");
    const ids = dinner?.postings.map((p) => p.id) ?? [];
    expect(ids).toContain("shared:tokyo:dinner.1");
    expect(ids.filter(isWrittenId)).toEqual([]);
  });
});

describe("isGroupModule", () => {
  it("tells a group ledger by its first record", () => {
    expect(isGroupModule(parse("trip.hueke", GROUP))).toBe(true);
    expect(isGroupModule(parse("main.hueke", MAIN))).toBe(false);
    expect(isGroupModule(parse("late.hueke", `option timezone UTC\n${GROUP}`))).toBe(false);
  });
});

describe("times of a group ledger with its own time zone", () => {
  it("carry the zone in rows, named on its chip by its last part", () => {
    const tokyo = GROUP.replace(
      "account-root Pay asset\n",
      "option timezone Asia/Tokyo\naccount-root Pay asset\n",
    ).replace("2026-10-20 *", "2026-10-20T19:00 *");
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": tokyo });
    const rows = postingRows(
      hueke,
      hueke.transactions.flatMap((t) => t.postings),
      "effective",
    );
    expect(rows.map((r) => r.date)).toEqual([
      "2026-10-20T19:00[Asia/Tokyo]",
      "2026-10-20T19:00[Asia/Tokyo]",
      "2026-10-20T19:00[Asia/Tokyo]",
      "2026-10-21",
      "2026-10-21",
    ]);
  });
});

describe("an actual payment with its converted transaction", () => {
  const PAID = `${MAIN}
2026-10-22 * "Dinner, paid" #shared:tokyo:dinner
    Shared:trip        1000 NTD
    Liabilities:Card  -1000 NTD
`;
  it("is shown as the converted transaction, with the postings of both", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const payment = hueke.transactions.find((t) => t.description === "Dinner, paid");
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    expect(payment && pairedConverted(hueke, payment)).toBe(dinner);
    expect(payment && shownTransaction(hueke, payment)).toBe(dinner);
    const merged = dinner && withPayment(hueke, dinner);
    expect(merged?.postings.map((p) => `${p.account} ${p.amount.value}`)).toEqual([
      "Expenses:Travel:Food 500",
      "Shared:trip 500",
      "Liabilities:Card -1000",
    ]);
  });
  it("keeps the shared account at zero when the owner bears it all", () => {
    const own = GROUP.replace(
      "    Expenses:Food   1000 NTD\n",
      "    Expenses:Food   1000 NTD\n        split @ME\n",
    );
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": own });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(merged?.postings.map((p) => `${p.account} ${p.amount.value}`)).toEqual([
      "Expenses:Travel:Food 1000",
      "Shared:trip 0",
      "Liabilities:Card -1000",
    ]);
  });
  it("is one item of a feed and of a calendar day, on the payment's day", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const postings = hueke.transactions.flatMap((t) => t.postings);
    const items = feed(hueke, postings, () => true);
    expect(items.map((x) => (x.kind === "transaction" ? [x.transaction.id, x.date] : []))).toEqual([
      ["~1", "2026-10-21"],
      ["shared:tokyo:dinner", "2026-10-22"],
    ]);
    const days = transactionsBetween(hueke, "2026-10-20", "2026-10-22");
    expect([...days].map(([day, list]) => [day, list.map((t) => t.id)])).toEqual([
      ["2026-10-21", ["~1"]],
      ["2026-10-22", ["shared:tokyo:dinner"]],
    ]);
    // Not on the group transaction's day, nor on the payment's when that is outside.
    expect([...transactionsBetween(hueke, "2026-10-20", "2026-10-20")]).toEqual([]);
  });
  it("takes the payment's effective time and keeps the group transaction's accounting time", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(merged?.effective.literal).toBe("2026-10-22");
    expect(merged?.accounting.literal).toBe("2026-10-20");
    // The share takes the pair's time too, as it took the converted transaction's.
    expect(merged?.postings.map((p) => p.effective.literal)).toEqual([
      "2026-10-22",
      "2026-10-22",
      "2026-10-22",
    ]);
  });
  it("stands at the payment's time when only the payment matches", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    // The payment, written on 2026-10-22, and the lunch of 2026-10-21; not the dinner itself.
    const postings = hueke.transactions
      .filter((t) => t.id !== "shared:tokyo:dinner")
      .flatMap((t) => t.postings);
    const items = feed(hueke, postings, () => true);
    expect(items.map((x) => (x.kind === "transaction" ? [x.transaction.id, x.date] : []))).toEqual([
      ["~1", "2026-10-21"],
      ["shared:tokyo:dinner", "2026-10-22"],
    ]);
  });
  it("stands at the payment's time, after the items of the same time", () => {
    // A lunch at noon and one in Tokyo's evening, on the payment's day; the payment has no time.
    const main = `${PAID}
2026-10-22T12:00 * "Noon"
    Expenses:Food   100 NTD
    Assets:Cash
2026-10-22T23:30[Asia/Tokyo] * "Late"
    Expenses:Food   100 NTD
    Assets:Cash
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const postings = hueke.transactions.flatMap((t) => t.postings);
    const items = feed(hueke, postings, () => true);
    const names = items.map((x) => (x.kind === "transaction" ? x.transaction.description : ""));
    // 23:30 in Tokyo is 22:30 in Taipei, before the end of the ledger's day.
    expect(names).toEqual(["Lunch", "Noon", "Late", "Dinner"]);
  });
  it("is one record among the records linked to the converted transaction", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const records = dinner && subjectRecords(hueke, linkedSubject(hueke, dinner));
    const shown = records?.items.map((x) =>
      x.kind === "transaction" ? shownTransaction(hueke, x.transaction).id : x.kind,
    );
    expect(shown).toEqual(["shared:tokyo:dinner"]);
  });
  it("is one posting on the shared account, at the payment's time", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const onShared = query(hueke).accounts("Shared:trip").postings();
    // Core moves the converted transaction to the payment's time, after the payment.
    expect(onShared.map((p) => p.amount.value)).toEqual(["1000", "-500"]);
    const paired = pairedPostings(hueke, onShared);
    expect(paired.map((p) => [p.transaction, p.amount.value, p.effective.literal])).toEqual([
      ["shared:tokyo:dinner", "500", "2026-10-22"],
    ]);
    // The same object each time, so a running balance kept by posting finds it.
    expect(pairedPostings(hueke, onShared)[0]).toBe(paired[0]);
    // With only the payment listed, it is the same one.
    const payment = onShared.filter((p) => p.transaction !== "shared:tokyo:dinner");
    expect(pairedPostings(hueke, payment)).toEqual(paired);
    // As postings of a feed, one item on the payment's day.
    const items = feed(hueke, onShared, () => false);
    expect(
      items.map((x) => (x.kind === "posting" ? [x.date, x.row.posting.amount.value] : [])),
    ).toEqual([["2026-10-22", "500"]]);
    // Other postings as they are.
    const card = query(hueke).accounts("Liabilities:Card").postings();
    expect(pairedPostings(hueke, card)).toEqual(card);
  });
  it("puts the converted share at the payment's time in its account's list", () => {
    const main = `${PAID}
2026-10-21 * "Snack"
    Expenses:Travel:Food    30 NTD
    Assets:Cash
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const food = pairedPostings(hueke, query(hueke).accounts("Expenses:Travel").postings());
    expect(food.map((p) => [p.amount.value, p.effective.literal])).toEqual([
      ["30", "2026-10-21"],
      ["500", "2026-10-22"],
    ]);
  });
  it("stands at the payment's time when the group transaction is listed before others", () => {
    // Paid later, after another posting on the shared account.
    const main = `${MAIN}
2026-10-23 * "Dinner, paid" #shared:tokyo:dinner
    Shared:trip        1000 NTD
    Liabilities:Card  -1000 NTD

2026-10-21 * "Snack, owed"
    Shared:trip          30 NTD
    Assets:Cash         -30 NTD
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const listed = query(hueke).accounts("Shared:trip").postings();
    expect(listed.map((p) => p.amount.value)).toEqual(["30", "1000", "-500"]);
    const paired = pairedPostings(hueke, listed);
    // The snack of 2026-10-21 comes first, before the pair of 2026-10-23.
    expect(paired.map((p) => [p.transaction, p.amount.value])).toEqual([
      ["~3", "30"],
      ["shared:tokyo:dinner", "500"],
    ]);
    const rows = postingRows(hueke, paired, "effective");
    expect(rows.map((r) => r.date)).toEqual(["2026-10-21", "2026-10-23"]);
  });
  it("takes the latest time of the payment's postings on the shared account", () => {
    // A deposit and the rest, in one payment.
    const main = `${MAIN}
2026-10-18 * "Dinner, deposit and rest" #shared:tokyo:dinner
    Shared:trip         300 NTD [2026-10-18]
    Liabilities:Card   -300 NTD
    Shared:trip         700 NTD [2026-10-25]
    Liabilities:Card   -700 NTD
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(merged?.effective.literal).toBe("2026-10-18");
    const shared = merged?.postings.find((p) => p.account === "Shared:trip");
    expect([shared?.amount.value, shared?.effective.literal]).toEqual(["500", "2026-10-25"]);
  });
  it("takes the latest time on the shared account when the payment is a period", () => {
    const main = `${MAIN}
2026-10-24..2026-10-26 * "Dinner, paid over days" #shared:tokyo:dinner
    Shared:trip         400 NTD [2026-10-24]
    Liabilities:Card   -400 NTD [2026-10-24]
    Shared:trip         600 NTD [2026-10-26]
    Liabilities:Card   -600 NTD [2026-10-26]
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(merged?.effective.literal).toBe("2026-10-26");
    expect(merged?.accounting.literal).toBe("2026-10-20");
    // On the calendar, a day of its own, not a bar.
    const days = transactionsBetween(hueke, "2026-10-20", "2026-10-31");
    expect([...days].map(([day, list]) => [day, list.map((t) => t.id)])).toEqual([
      ["2026-10-21", ["~1"]],
      ["2026-10-26", ["shared:tokyo:dinner"]],
    ]);
    expect(barsBetween(hueke, "2026-10-20", "2026-10-31")).toEqual([]);
  });
  it("stands at the pair's time in a feed, not at an earlier posting of the payment", () => {
    const main = `${MAIN}
2026-10-24..2026-10-26 * "Dinner, paid over days" #shared:tokyo:dinner
    Shared:trip         1000 NTD [2026-10-26]
    Liabilities:Card   -1000 NTD [2026-10-24]

2026-10-25 * "Mid"
    Expenses:Food   100 NTD
    Assets:Cash
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const postings = hueke.transactions.flatMap((t) => t.postings);
    const items = feed(hueke, postings, () => true);
    expect(
      items.map((x) => (x.kind === "transaction" ? [x.transaction.description, x.date] : [])),
    ).toEqual([
      ["Lunch", "2026-10-21"],
      ["Mid", "2026-10-25"],
      ["Dinner", "2026-10-26"],
    ]);
  });
  it("lists a loose share and dates it at the pair's time on each axis", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const share = query(hueke).accounts("Expenses:Travel").postings();
    const items = feed(hueke, share, () => false);
    expect(items.map((x) => (x.kind === "posting" ? x.date : ""))).toEqual(["2026-10-22"]);
    // The same object each time.
    const again = feed(hueke, share, () => false);
    expect(again[0]?.kind === "posting" && again[0].row.posting).toBe(
      items[0]?.kind === "posting" && items[0].row.posting,
    );
    const listed = pairedPostings(hueke, share, "txn-effective");
    expect(postingRows(hueke, listed, "txn-effective").map((r) => r.date)).toEqual(["2026-10-22"]);
    expect(postingRows(hueke, listed, "accounting").map((r) => r.date)).toEqual(["2026-10-20"]);
    // Shown whole, it is under its accounting day on that axis.
    const whole = feed(hueke, share, () => true, "accounting");
    expect(whole.map((x) => (x.kind === "transaction" ? x.date : ""))).toEqual(["2026-10-20"]);
    // An account's heatmap puts it on the same day as its timeline.
    expect([...dailySums(hueke, listed, "txn-effective", "NTD")]).toEqual([["2026-10-22", "500"]]);
  });
  it("keeps the payment's own postings at their own times", () => {
    // A fee on the payment, under the account listed, with an accounting time of its own.
    const main = `${MAIN}
2026-10-22=2026-10-30 * "Dinner, paid" #shared:tokyo:dinner
    Shared:trip           1000 NTD
    Expenses:Travel:Fee     10 NTD
    Liabilities:Card     -1010 NTD
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const listed = query(hueke).axis("accounting").accounts("Expenses:Travel").postings();
    const paired = pairedPostings(hueke, listed, "accounting");
    expect(
      postingRows(hueke, paired, "accounting").map((r) => [r.date, r.posting.amount.value]),
    ).toEqual([
      ["2026-10-20", "500"],
      ["2026-10-30", "10"],
    ]);
  });
  it("adds up the shared account per commodity, a commodity of the payment alone included", () => {
    // The group spent NTD; the owner paid partly in USD, which does not match.
    const main = `${MAIN}
2026-10-22 * "Dinner, paid in two" #shared:tokyo:dinner
    Shared:trip        1000 NTD
    Shared:trip           5 USD
    Liabilities:Card  -1000 NTD
    Liabilities:Card     -5 USD
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(
      merged?.postings.map((p) => `${p.account} ${p.amount.value} ${p.amount.commodity}`),
    ).toEqual([
      "Expenses:Travel:Food 500 NTD",
      "Shared:trip 500 NTD",
      "Shared:trip 5 USD",
      "Liabilities:Card -1000 NTD",
      "Liabilities:Card -5 USD",
    ]);
    const onShared = pairedPostings(hueke, query(hueke).accounts("Shared:trip").postings());
    expect(onShared.map((p) => [p.transaction, p.amount.value])).toEqual([
      ["shared:tokyo:dinner", "500"],
      ["shared:tokyo:dinner", "5"],
    ]);
  });
  it("dates the pair on the feed's axis, and shares its posting with the account's list", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const postings = hueke.transactions.flatMap((t) => t.postings);
    const time = (axis: "effective" | "accounting"): string[] =>
      feed(hueke, postings, () => true, axis).flatMap((x) =>
        x.kind === "transaction" && x.transaction.id === "shared:tokyo:dinner"
          ? [x.time.literal]
          : [],
      );
    expect(time("effective")).toEqual(["2026-10-22"]);
    expect(time("accounting")).toEqual(["2026-10-20"]);
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const merged = dinner && withPayment(hueke, dinner);
    expect(dinner && withPayment(hueke, dinner)).toBe(merged);
    const [listed] = pairedPostings(hueke, query(hueke).accounts("Shared:trip").postings());
    expect(merged?.postings.find((p) => p.account === "Shared:trip")).toBe(listed);
  });
  it("does not link the pair it shows as one", () => {
    const hueke = ledgerOf({ "main.hueke": PAID, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    const payment = hueke.transactions.find((t) => t.description === "Dinner, paid");
    if (!dinner || !payment) throw new Error("missing");
    expect(linkedSubject(hueke, dinner).anchors).toEqual(["tokyo:dinner"]);
    expect(withoutPair(hueke, dinner, linkedSubject(hueke, dinner)).anchors).toEqual([]);
    expect(withoutPair(hueke, payment, linkedSubject(hueke, payment)).anchors).toEqual([]);
    // The card draws the pair as one, a copy of the converted transaction.
    const merged = withPayment(hueke, dinner);
    expect(withoutPair(hueke, merged, linkedSubject(hueke, merged)).anchors).toEqual([]);
  });
  it("still links what else carries the converted transaction's tag", () => {
    const main = `${PAID}
2026-10-23 * "Dinner, again" #shared:tokyo:dinner
    Shared:trip        1000 NTD
    Liabilities:Card  -1000 NTD
`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    if (!dinner) throw new Error("missing");
    expect(withoutPair(hueke, dinner, linkedSubject(hueke, dinner)).anchors).toEqual([
      "tokyo:dinner",
    ]);
  });
});

describe("the group of a group ledger", () => {
  const EVENT = `2026-10-19..2026-10-21 %shared:tokyo "Tokyo trip"\n`;

  it("tags each converted transaction with the group ledger's name", () => {
    const hueke = ledgerOf({ "main.hueke": `${MAIN}${EVENT}`, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    expect(dinner?.tags.map(tagKey)).toContain("shared:tokyo");
    expect(tagTarget(hueke, "shared:tokyo")).toBe("shared:tokyo");
    expect(membersOf(hueke, "shared:tokyo")).toMatchObject({ count: 1, primary: { count: 0 } });
  });

  it("is the primary tag of each converted transaction with as ^", () => {
    const main = `${MAIN.replace("as tokyo", "as ^tokyo")}${EVENT}`;
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
    const dinner = hueke.transactions.find((t) => t.id === "shared:tokyo:dinner");
    expect(dinner?.primaryTag).toBe("shared:tokyo");
    expect(tagList(hueke)).toContainEqual({
      key: "shared:tokyo",
      text: "#shared:tokyo",
      primary: true,
    });
    expect(membersOf(hueke, "shared:tokyo")).toMatchObject({ count: 1, primary: { count: 1 } });
    const found = [...taggedOrPrimary(query(hueke), ["shared:tokyo"])].map((t) => t.id);
    expect(found).toEqual(["shared:tokyo:dinner"]);
  });
});

describe("keyOfPrimary and primaryOfKey", () => {
  it("keep the scope shared and leave out the scope tag", () => {
    expect(keyOfPrimary("travel")).toBe("tag:travel");
    expect(keyOfPrimary("shared:tokyo")).toBe("shared:tokyo");
    expect(primaryOfKey("tag:travel")).toBe("travel");
    expect(primaryOfKey("shared:tokyo")).toBe("shared:tokyo");
    expect(primaryOfKey("shared:tokyo:dinner")).toBeUndefined();
    expect(primaryOfKey("refund:t_taxi")).toBeUndefined();
  });
});

describe("use counts", () => {
  it("count what a group ledger writes on a converted transaction, not what the conversion adds", () => {
    const main = MAIN.replace("source trip.hueke as tokyo", "source trip.hueke as ^tokyo");
    const group = GROUP.replace(
      '2026-10-20 * %dinner "Dinner"\n    Expenses:Food   1000 NTD\n',
      '2026-10-20 * %dinner "Dinner" @SHOP #food\n    Expenses:Food   1000 NTD #receipt\n',
    );
    const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": group });
    const tags = new Map(tagsByUse(hueke).map((x) => [x.key, x.count]));
    expect(tags.get("tag:food")).toBe(1);
    expect(tags.get("tag:receipt")).toBe(1);
    // `^shared:tokyo` and `#system:shared` are the conversion's.
    expect(tags.get("shared:tokyo") ?? 0).toBe(0);
    expect(tags.get("system:shared") ?? 0).toBe(0);
    const entities = new Map(entitiesByUse(hueke).map((x) => [x.id, x.count]));
    expect(entities.get("SHOP")).toBe(1);
  });
});

describe("the group table", () => {
  it("is the group ledger of a shared group, none for another tag", () => {
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": GROUP });
    expect(groupOfTag(hueke, "shared:tokyo")?.path).toBe("trip.hueke");
    expect(groupOfTag(hueke, "tag:tokyo")).toBeUndefined();
    expect(groupOfTag(hueke, "shared:kyoto")).toBeUndefined();
    // An actual payment's tag names a group transaction, not the group.
    expect(groupOfTag(hueke, "shared:tokyo:dinner")).toBeUndefined();
  });
  it("lists the rows by their times, as far as each is written", () => {
    // Written out of order, one with a time of day.
    const group = `${GROUP}
2026-10-18T19:30 * %sushi "Sushi"
    Expenses:Food   600 NTD
    Pay:Card       -600 NTD @AMY

2026-10-18 * %bus "Bus"
    Expenses:Transport   100 NTD
    Pay:Card            -100 NTD @ME
`;
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": group });
    const g = groupOfTag(hueke, "shared:tokyo");
    expect(g?.rows.map((r) => r.id)).toEqual(["dinner", "sushi", "bus"]);
    expect(g && groupRowsByTime(g).map((r) => [r.id, r.effective.literal])).toEqual([
      ["sushi", "2026-10-18T19:30"],
      ["bus", "2026-10-18"],
      ["dinner", "2026-10-20"],
    ]);
    expect(
      g && groupDays(g).map((d) => [d.day, d.rows.map((r) => [r.row.id, r.clock ?? ""])]),
    ).toEqual([
      [
        "2026-10-18",
        [
          ["sushi", "19:30"],
          ["bus", ""],
        ],
      ],
      ["2026-10-20", [["dinner", ""]]],
    ]);
  });
  it("finds Core's diagnostics on a row without positions", () => {
    const group = `${GROUP}
2026-10-21 * %taxi "Taxi"
    Expenses:Transport   300 NTD
    Pay:Cash            -300 NTD
`;
    const hueke = ledgerOf({ "main.hueke": MAIN, "trip.hueke": group });
    const g = groupOfTag(hueke, "shared:tokyo");
    const [dinner, taxi] = g?.rows ?? [];
    expect(taxi?.positions).toBeUndefined();
    const all = check(hueke);
    expect(g && taxi && groupRowDiagnostics(all, g, taxi).map((d) => d.code)).toEqual([
      "shared.missing-member",
    ]);
    expect(g && dinner && groupRowDiagnostics(all, g, dinner)).toEqual([]);
    // Only in the group ledger, and only within the row.
    const [found] = g && taxi ? groupRowDiagnostics(all, g, taxi) : [];
    const end = taxi?.span?.end ?? 0;
    const others =
      found === undefined
        ? []
        : [
            { ...found, source: "main.hueke" },
            { ...found, span: { start: end, end: end + 1 } },
          ];
    expect(others).toHaveLength(2);
    expect(g && taxi && groupRowDiagnostics(others, g, taxi)).toEqual([]);
  });
});
