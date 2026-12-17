import { describe, expect, it } from "vitest";
import {
  amountParts,
  balanceOf,
  commoditiesByUse,
  halfWidth,
  inputProblem,
  isWritableMeta,
  metaKeys,
  metaValues,
  readAmount,
  readClock,
  timeParts,
  timeText,
  turnedNumber,
  typedAmount,
  zoneNow,
} from "../../srcs/ledger/input";
import { DECLARATIONS, ledger } from "../helpers";

const LOST = "nothing to read";

describe("inputProblem", () => {
  it("gives Core's reason for a record it cannot read, and none for one it can", () => {
    const hueke = ledger(DECLARATIONS);
    expect(inputProblem(hueke, "2026-10-20 @NAT #trip", LOST)).toBeUndefined();
    expect(inputProblem(hueke, "2026-13-20", LOST)).toContain("2026-13-20");
    // The same again, as a form asks whenever it changes.
    expect(inputProblem(hueke, "2026-13-20", LOST)).toContain("2026-13-20");
    expect(inputProblem(hueke, "2026-10-20 @NAT #trip", LOST)).toBeUndefined();
  });

  it("says what it is given where there is no record in the text", () => {
    expect(inputProblem(ledger(DECLARATIONS), "someday", LOST)).toBe(LOST);
  });

  it("refuses a text whose end Core would take for a comment", () => {
    expect(inputProblem(ledger(DECLARATIONS), "2026-10-20 @N;AT", LOST)).toBe(LOST);
  });

  it("leaves what needs the rest of the ledger to the check before writing", () => {
    const hueke = ledger(DECLARATIONS);
    for (const record of [
      "2026-10-31 balance Assets:Cash 100 NTD",
      "2026-10-20 #refund:t_taxi",
      "2026-10-20 #shared:trip",
    ])
      expect(inputProblem(hueke, record, LOST)).toBeUndefined();
    // What is wrong with the record itself is still said.
    expect(inputProblem(hueke, "2026-13-31 balance Assets:Cash 100 NTD", LOST)).toBeDefined();
  });

  it("reads with the options and commodities of the root, and nothing else of it", () => {
    const amount = (text: string): string =>
      `2026-10-20\n    Expenses:Food  ${text}\n    Assets:Cash`;
    const comma = `option timezone Asia/Taipei
option decimal-mark ,

commodity NTD
    precision 0
    alias NT$ prefix
    alias 元 suffix
`;
    const plain = ledger(DECLARATIONS);
    expect(inputProblem(ledger(comma), amount("1.234,5 NTD"), LOST)).toBeUndefined();
    expect(inputProblem(plain, amount("1.234,5 NTD"), LOST)).toBeDefined();
    for (const text of ["NT$180", "-NT$180", "180元", "180 元"])
      expect(inputProblem(ledger(comma), amount(text), LOST)).toBeUndefined();
    expect(inputProblem(plain, amount("NT$180"), LOST)).toBeDefined();
    // What is wrong elsewhere in the ledger is not told of the field.
    const broken = ledger(`${comma}
2026-10-11 "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -200 NTD
`);
    expect(inputProblem(broken, amount("180 NTD"), LOST)).toBeUndefined();
  });
});

describe("halfWidth", () => {
  it("writes full-width digits, letters and signs as the ledger does", () => {
    expect(halfWidth(" １８０　ＮＴＤ ")).toBe("180 NTD");
    expect(halfWidth("＃ｔｒｉｐ")).toBe("#trip");
    expect(halfWidth("資產：現金")).toBe("資產:現金");
  });
});

describe("amountParts", () => {
  it.each([
    ["180 NTD", "180", "NTD"],
    ["-1,234.5 USD", "-1,234.5", "USD"],
    ["180NTD", "180", "NTD"],
    ["180元", "180", "元"],
    ["(1000/3) NTD", "(1000/3)", "NTD"],
    ["180", "180", ""],
    // Not an amount: left whole, for Core to say why.
    ["abc", "abc", ""],
    ["-", "-", ""],
  ])("splits %s after the number", (text, number, commodity) => {
    expect(amountParts(text, undefined)).toEqual({ number, commodity });
  });

  it("takes the commodity a prefix alias names, where it is known", () => {
    expect(amountParts("NT$180", "NTD")).toEqual({ number: "180", commodity: "NTD" });
    expect(amountParts("-NT$ 180", "NTD")).toEqual({ number: "-180", commodity: "NTD" });
    expect(amountParts("NT$180", undefined)).toEqual({ number: "NT$180", commodity: "" });
  });

  it("is empty without an amount", () => {
    expect(amountParts(undefined, "NTD")).toEqual({ number: "", commodity: "" });
  });
});

describe("typedAmount", () => {
  it.each([
    ["180 NTD", "180", "NTD"],
    ["１８０元", "180", "元"],
    ["(1000/3) NTD", "(1000/3)", "NTD"],
    // Without one, the commodity is for the caller to say.
    ["180", "180", undefined],
    ["", "", undefined],
    ["-", "-", undefined],
    ["abc", "abc", undefined],
    // One before the number stays with it, so there is none besides.
    ["NT$180", "NT$180", ""],
    ["-NT$ 180", "-NT$ 180", ""],
    ["USD 5", "USD 5", ""],
    // What follows the number is no commodity.
    ["1000/3", "1000/3", undefined],
    ["1+2", "1+2", undefined],
    ["1 000", "1 000", undefined],
    ["180;", "180;", undefined],
  ])("reads %s", (text, number, commodity) => {
    expect(typedAmount(text)).toEqual({ number, commodity });
  });
});

describe("timeParts and timeText", () => {
  it.each([
    ["2026-10-12", "2026-10-12", "", ""],
    ["2026-10-12T09:30", "2026-10-12", "09:30", ""],
    ["2026-10-12T09:30:15", "2026-10-12", "09:30:15", ""],
    ["2026-10-12T09:30[Asia/Tokyo]", "2026-10-12", "09:30", "Asia/Tokyo"],
    ["2026-10-12[Asia/Tokyo]", "2026-10-12", "", "Asia/Tokyo"],
    ["2026-11", "2026-11", "", ""],
    ["2026-11[Asia/Tokyo]", "2026-11", "", "Asia/Tokyo"],
    ["2026", "2026", "", ""],
    ["", "", "", ""],
    // One they cannot split is whole in the date.
    ["2026-10-12T09:30+08:00", "2026-10-12T09:30+08:00", "", ""],
    ["2026-10-12T9:30", "2026-10-12T9:30", "", ""],
    ["2026-10-12T09:30[Asia/Tokyo", "2026-10-12T09:30[Asia/Tokyo", "", ""],
  ])("splits %s, and puts it together again", (time, date, clock, zone) => {
    expect(timeParts(time)).toEqual({ date, clock, zone });
    expect(timeText({ date, clock, zone })).toBe(time);
  });

  it("takes a time typed whole in the date as all of it", () => {
    const parts = { clock: "18:00", zone: "Asia/Taipei" };
    for (const date of ["2026-10-12T09:30", "2026-10-12[Asia/Tokyo]"])
      expect(timeText({ date, ...parts })).toBe(date);
  });
});

describe("readClock", () => {
  it.each([
    ["930", "09:30"],
    ["1830", "18:30"],
    ["9:30", "09:30"],
    [" ９：３０ ", "09:30"],
    ["9", "09:00"],
    ["0", "00:00"],
    ["23:59:59", "23:59:59"],
    ["093015", "09:30:15"],
    ["", ""],
    // Not a time of day: left as typed, for Core to say why.
    ["24:00", "24:00"],
    ["9:75", "9:75"],
    ["9:3", "9:3"],
    ["235960", "235960"],
    ["noon", "noon"],
  ])("reads %s as %s", (text, clock) => {
    expect(readClock(text)).toBe(clock);
  });
});

describe("isWritableMeta", () => {
  const hueke = ledger(DECLARATIONS);

  it.each([
    ["note", "night fare"],
    ["a-b_2", "x"],
    ["備註", "夜間"],
    ["note", ""],
    ["note", 'with ; a mark, a: colon and "quotes"'],
    ["BankText", "one\ntwo\n\nthree"],
  ])("takes the key %s with the value %j", (key, value) => {
    expect(isWritableMeta(hueke, key, value)).toBe(true);
  });

  it.each(["", "1st", "two words", "a:b", "a;b", "-a"])("refuses the key %j", (key) => {
    expect(isWritableMeta(hueke, key, "x")).toBe(false);
  });
});

describe("metaKeys and metaValues", () => {
  const hueke = ledger(`${DECLARATIONS}
2026-10-11 "Taxi"
    ;; plate: ABC
    ;; note: night
    Expenses:Transport    300 NTD
        ;; receipt: 12
    Assets:Cash

2026-10-12 "Bus" ;; note: day
    Expenses:Transport    30 NTD
        ;; note: day
    Assets:Cash
`);

  it("list what transactions and postings use, with how often, those used most first", () => {
    expect(metaKeys(hueke)).toEqual([
      ["note", 3],
      ["plate", 1],
      ["receipt", 1],
    ]);
    expect(metaValues(hueke, "note")).toEqual([
      ["day", 2],
      ["night", 1],
    ]);
    expect(metaValues(hueke, "plate")).toEqual([["ABC", 1]]);
  });

  it("list nothing for a key not used, or in a ledger without any", () => {
    expect(metaValues(hueke, "color")).toEqual([]);
    expect(metaKeys(ledger(DECLARATIONS))).toEqual([]);
  });
});

describe("commoditiesByUse", () => {
  it("lists the ledger's commodities, those of most postings first, by their codes", () => {
    const hueke = ledger(`option timezone Asia/Taipei

commodity USD
commodity NTD
    alias 元 suffix
commodity JPY

2026-10-11 "Taxi"
    Expenses:Transport    300元
    Assets:Cash          -300 NTD
`);
    expect(commoditiesByUse(hueke)).toEqual([
      ["NTD", 2],
      ["USD", 0],
      ["JPY", 0],
    ]);
  });
});

describe("turnedNumber", () => {
  it.each([
    ["180", "-180"],
    ["-180", "180"],
    ["(10/3)", "-(10/3)"],
    ["-(10/3)", "(10/3)"],
    // Nothing to turn yet.
    ["", ""],
    ["-", "-"],
  ])("turns %s into %s", (number, turned) => {
    expect(turnedNumber(number)).toBe(turned);
  });
});

describe("balanceOf", () => {
  const hueke = ledger(DECLARATIONS);

  it("has nothing to say of postings that balance", () => {
    expect(balanceOf(hueke, [{ amount: "120 NTD" }, { amount: "-120 NTD" }])).toEqual({});
  });

  it("gives what is left, without its sign", () => {
    for (const amount of ["-100 NTD", "-140 NTD"])
      expect(balanceOf(hueke, [{ amount: "120 NTD" }, { amount }])).toEqual({
        left: { value: "20", commodity: "NTD" },
      });
  });

  it("gives the amount of the posting without one", () => {
    expect(balanceOf(hueke, [{ amount: "120 NTD" }, {}])).toEqual({
      filled: { value: "-120", commodity: "NTD" },
    });
  });

  it("counts a price, and a cost, for each unit or in total", () => {
    const filled = (value: string) => ({ filled: { value, commodity: "NTD" } });
    const ten = { amount: "10 USD" };
    const unit = { kind: "unit", amount: "30 NTD" } as const;
    const total = { kind: "total", amount: "290 NTD" } as const;
    expect(balanceOf(hueke, [{ ...ten, price: unit }, {}])).toEqual(filled("-300"));
    expect(balanceOf(hueke, [{ ...ten, price: total }, {}])).toEqual(filled("-290"));
    expect(balanceOf(hueke, [{ ...ten, cost: unit }, {}])).toEqual(filled("-300"));
  });

  it("gives Core's reason where several commodities leave no one amount", () => {
    const state = balanceOf(hueke, [{ amount: "10 USD" }, { amount: "5 NTD" }, {}]);
    expect(state?.filled).toBeUndefined();
    expect(state?.problem).toMatch(/\S/);
    const all = balanceOf(hueke, [{ amount: "10 USD" }, { amount: "5 NTD" }]);
    expect(all?.left).toBeUndefined();
    expect(all?.problem).toMatch(/\S/);
  });

  it("says nothing while an amount cannot be read", () => {
    expect(balanceOf(hueke, [{ amount: "abc" }, {}])).toBeUndefined();
  });
});

describe("zoneNow", () => {
  const NOON = new Date("2026-10-12T04:00:00Z");

  it("is the device's zone where its clock shows another time than the ledger's", () => {
    expect(zoneNow("Asia/Taipei", "Asia/Tokyo", NOON)).toBe("Asia/Tokyo");
    expect(zoneNow("Asia/Taipei", "America/New_York", NOON)).toBe("America/New_York");
  });

  it("is none in the ledger's zone, or one with the same time", () => {
    expect(zoneNow("Asia/Taipei", "Asia/Taipei", NOON)).toBe("");
    expect(zoneNow("Asia/Taipei", "Asia/Shanghai", NOON)).toBe("");
  });

  it("is none for a zone the platform does not know", () => {
    expect(zoneNow("Mars/Base", "Asia/Tokyo", NOON)).toBe("");
  });
});

describe("readAmount", () => {
  const hueke = ledger(DECLARATIONS);

  it("reads an amount as Core does, an expression among them", () => {
    expect(readAmount(hueke, "-1,200", "NTD")).toEqual({ value: "-1200", commodity: "NTD" });
    expect(readAmount(hueke, "(100+20)", "NTD")).toEqual({ value: "120", commodity: "NTD" });
  });

  it("is none while there is nothing to read", () => {
    expect(readAmount(hueke, " ", "NTD")).toBeUndefined();
    expect(readAmount(hueke, "-", "NTD")).toBeUndefined();
    expect(readAmount(hueke, "abc", "NTD")).toBeUndefined();
  });
});
