import { describe, expect, it } from "vitest";
import {
  addTransaction,
  check,
  Hueke,
  parse,
  removeTransaction,
  type TextPatch,
} from "@hueke/hueke";
import { fileEdits, isWritable, newProblems, targetFile } from "../../srcs/ledger/write";
import { DECLARATIONS, ledger } from "../helpers";

const MAIN = `${DECLARATIONS}
include "part.hueke"

2026-10-11 * %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash          -300 NTD
`;

const PART = `2026-10-12 * "Taxi refund" #refund:t_taxi
    Assets:Cash           100 NTD
    Expenses:Transport   -100 NTD
`;

/** A ledger of `main.hueke` including `part.hueke`. */
function twoFiles(main = MAIN, part = PART): Hueke {
  const hueke = new Hueke();
  hueke.load("main.hueke", parse("main.hueke", main));
  hueke.load("part.hueke", parse("part.hueke", part));
  hueke.init("main.hueke");
  return hueke;
}

/** A transaction as written, read through the parser. */
function written(text: string) {
  const item = parse("new.hueke", text).items[0];
  if (item?.kind !== "transaction") throw new Error("not a transaction");
  return item;
}

const LUNCH = written(`2026-10-20 * "Lunch"
    Expenses:Food    120 NTD
    Assets:Cash
`);

/** What a problem is, without where. */
const what = (d: { severity: string; code: string }): string => `${d.severity} ${d.code}`;

describe("fileEdits", () => {
  it("groups the patches by file, in the order the files first come, with each file's text", () => {
    const hueke = twoFiles();
    const add = (source: string): TextPatch =>
      addTransaction(hueke, { source, transaction: LUNCH });
    const first = add("part.hueke");
    const second = removeTransaction(hueke, { id: "t_taxi" });
    const third = add("part.hueke");
    const edits = fileEdits(hueke, [first, second, third]);
    expect(edits.map((e) => e.path)).toEqual(["part.hueke", "main.hueke"]);
    expect(edits[0]?.patches).toEqual([first, third]);
    expect(edits[0]?.base).toBe(PART);
    expect(edits[1]?.patches).toEqual([second]);
    expect(edits[1]?.base).toBe(MAIN);
  });

  it("is empty without patches", () => {
    expect(fileEdits(twoFiles(), [])).toEqual([]);
  });
});

describe("newProblems", () => {
  it("reports what removing a transaction another record points to brings", () => {
    const hueke = twoFiles();
    const before = check(hueke);
    const edits = fileEdits(hueke, [removeTransaction(hueke, { id: "t_taxi" })]);
    const found = newProblems(hueke, edits, before, false);
    expect(found.map(what)).toEqual(["error tag.wrong-target"]);
    expect(found[0]?.source).toBe("part.hueke");
  });

  it("is empty for an edit that brings nothing new", () => {
    const hueke = twoFiles();
    const edits = fileEdits(hueke, [
      addTransaction(hueke, { source: "part.hueke", transaction: LUNCH }),
    ]);
    expect(newProblems(hueke, edits, check(hueke), false)).toEqual([]);
  });

  it("does not repeat problems the ledger has, but counts each one", () => {
    // The refund points to nothing already.
    const hueke = twoFiles(MAIN, PART.replace("t_taxi", "t_gone"));
    const before = check(hueke);
    expect(before.filter((d) => d.code === "tag.wrong-target")).toHaveLength(1);
    const unrelated = fileEdits(hueke, [
      addTransaction(hueke, { source: "main.hueke", transaction: LUNCH }),
    ]);
    expect(newProblems(hueke, unrelated, before, false)).toEqual([]);
    // A second refund pointing to the same missing transaction is the same problem once more.
    const again = written(PART.replace("t_taxi", "t_gone"));
    const twice = fileEdits(hueke, [
      addTransaction(hueke, { source: "part.hueke", transaction: again }),
    ]);
    expect(newProblems(hueke, twice, before, false).map(what)).toEqual(["error tag.wrong-target"]);
  });

  it("leaves out information", () => {
    // An undeclared commodity is only information: its precision is inferred.
    const hueke = ledger(DECLARATIONS);
    const text = `2026-10-20 * "Lunch"
    Expenses:Food    10 EUR
    Assets:Cash
`;
    const euro = written(text);
    expect(check(ledger(`${DECLARATIONS}\n${text}`)).map(what)).toContain(
      "info name.inferred-commodity",
    );
    const edits = fileEdits(hueke, [
      addTransaction(hueke, { source: "main.hueke", transaction: euro }),
    ]);
    expect(newProblems(hueke, edits, check(hueke), false)).toEqual([]);
  });

  it("checks in strict mode when asked", () => {
    const hueke = ledger(DECLARATIONS);
    const before = check(hueke);
    const edits = fileEdits(hueke, [
      addTransaction(hueke, { source: "main.hueke", transaction: LUNCH }),
    ]);
    expect(newProblems(hueke, edits, before, false)).toEqual([]);
    expect(newProblems(hueke, edits, before, true).map(what)).toEqual(["error strict.undeclared"]);
  });
});

describe("isWritable", () => {
  it("is true for a transaction written in the ledger's modules", () => {
    const hueke = twoFiles();
    expect(hueke.transactions.length).toBeGreaterThan(0);
    for (const tx of hueke.transactions) expect(isWritable(hueke, tx)).toBe(true);
  });

  it("is false for a transaction a pad generated", () => {
    const hueke = ledger(`${DECLARATIONS}
2026-10-25 balance Assets:Cash 500 NTD pad -> Expenses:Misc
`);
    const [pad] = hueke.transactions;
    expect(pad?.id).toBe("~balance.1");
    expect(pad && isWritable(hueke, pad)).toBe(false);
  });

  it("is false for a transaction converted from a group ledger", () => {
    const hueke = new Hueke();
    hueke.load(
      "main.hueke",
      parse(
        "main.hueke",
        `option timezone Asia/Taipei
account-root Shared shared
account Shared:trip
    source trip.hueke as tokyo
    self @ME
    map Expenses -> Expenses:Travel
    map Pay -> Assets:Cash
`,
      ),
    );
    hueke.load(
      "trip.hueke",
      parse(
        "trip.hueke",
        `module shared "Tokyo"
    share @ME 1
    share @AMY 1
account-root Pay asset

2026-10-20 * %dinner "Dinner"
    Expenses:Food   1000 NTD
    Pay:Card       -1000 NTD @ME
`,
      ),
    );
    hueke.init("main.hueke");
    const [dinner] = hueke.transactions;
    expect(dinner?.id).toBe("shared:tokyo:dinner");
    expect(dinner && isWritable(hueke, dinner)).toBe(false);
  });
});

describe("targetFile", () => {
  it("is the setting when it is a module of the ledger, else the root", () => {
    const hueke = twoFiles();
    expect(targetFile(hueke, "part.hueke")).toBe("part.hueke");
    expect(targetFile(hueke, " part.hueke ")).toBe("part.hueke");
    expect(targetFile(hueke, "other.hueke")).toBe("main.hueke");
    expect(targetFile(hueke, "")).toBe("main.hueke");
  });
});
