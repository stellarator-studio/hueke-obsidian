import { check, Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { moduleView } from "../../srcs/ledger/module";
import { DECLARATIONS, ledger, ledgerOf } from "../helpers";

const MAIN = `${DECLARATIONS}
include part.hueke
`;

const PART = `2026-01-05 * "Lunch"
    Expenses:Food  120 NTD
    Assets:Cash

2026-01-31 balance Assets:Cash -120 NTD

2026-02-01 price USD 31.5 NTD

2026-02-28 balance Assets:Cash 0 NTD
`;

/** A ledger of `main.hueke` including `part.hueke`. */
const twoFiles = (part = PART): Hueke => ledgerOf({ "main.hueke": MAIN, "part.hueke": part });

describe("moduleView", () => {
  it("lists a file's directives in written order, with their lines and text", () => {
    const view = moduleView("part.hueke", parse("part.hueke", PART));
    expect(view.directives.map((d) => [d.item.kind, d.line])).toEqual([
      ["transaction", 1],
      ["balance", 5],
      ["price", 7],
      ["balance", 9],
    ]);
    expect(view.directives[0]?.text).toBe(
      '2026-01-05 * "Lunch"\n    Expenses:Food  120 NTD\n    Assets:Cash',
    );
    expect(view.counts).toEqual([
      ["transaction", 1],
      ["balance", 2],
      ["price", 1],
    ]);
    expect(view.dates).toEqual({ first: "2026-01-05", last: "2026-01-05" });
  });

  it("finds nothing of a ledger for a file on its own", () => {
    const view = moduleView("part.hueke", parse("part.hueke", PART));
    expect(view.directives.every((d) => !d.transaction && !d.balance && !d.check)).toBe(true);
    expect(view.includedBy).toEqual([]);
  });

  it("links each directive to the record the ledger made of it, and a Balance to its check", () => {
    const hueke = twoFiles();
    const data = hueke.data.get("part.hueke");
    if (!data) throw new Error("part.hueke not loaded");
    const view = moduleView("part.hueke", data, hueke, check(hueke));
    const [lunch, january, price, february] = view.directives;
    expect(lunch?.transaction?.description).toBe("Lunch");
    expect(january?.check?.status).toBe("holds");
    expect(january?.transaction).toBeUndefined();
    expect(price?.transaction).toBeUndefined();
    expect(february?.check?.status).toBe("mismatch");
    expect(february?.diagnostics.map((d) => d.code)).toEqual(["balance.mismatch"]);
    expect(lunch?.diagnostics).toEqual([]);
  });

  it("says which file includes it, at which line, and what a file includes", () => {
    const hueke = twoFiles();
    const part = hueke.data.get("part.hueke");
    const main = hueke.data.get("main.hueke");
    if (!part || !main) throw new Error("modules not loaded");
    const includeLine = MAIN.split("\n").indexOf("include part.hueke") + 1;
    expect(moduleView("part.hueke", part, hueke).includedBy).toEqual([
      { source: "main.hueke", line: includeLine, column: 1 },
    ]);
    const root = moduleView("main.hueke", main, hueke);
    expect(root.includedBy).toEqual([]);
    expect(root.includes).toEqual([
      { written: "part.hueke", path: "part.hueke", line: includeLine },
    ]);
  });

  it("takes its first and last dates by when each starts, a week among them", () => {
    const text = `${DECLARATIONS}
2026-W40 "Fair week"

2026-11-20 * "Lunch"
    Expenses:Food  100 NTD
    Assets:Cash
`;
    const hueke = ledger(text);
    const module = hueke.data.get(hueke.root);
    if (!module) throw new Error("no module");
    expect(moduleView(hueke.root, module, hueke).dates).toEqual({
      first: "2026-W40",
      last: "2026-11-20",
    });
  });

  it("has no dates without transactions", () => {
    const view = moduleView("x.hueke", parse("x.hueke", "2026-02-01 price USD 31.5 NTD\n"));
    expect(view.dates).toBeUndefined();
  });
});

describe("moduleView of a group ledger", () => {
  it("says which shared account refers to it, at its declaration", () => {
    const main = `option timezone Asia/Taipei
commodity NTD
    precision 0
account-root Shared shared

account Shared:trip
    source trip.hueke as trip
    self @ME
`;
    const trip = `module shared "Trip"
    share @ME 1
    share @AMY 1

option timezone Asia/Taipei
`;
    const hueke = new Hueke();
    hueke.load("main.hueke", parse("main.hueke", main));
    hueke.load("trip.hueke", parse("trip.hueke", trip));
    hueke.init("main.hueke");
    const data = hueke.data.get("trip.hueke");
    if (!data) throw new Error("trip.hueke not loaded");
    expect(moduleView("trip.hueke", data, hueke).includedBy).toEqual([
      { source: "main.hueke", line: 6, column: 1 },
    ]);
  });
});
