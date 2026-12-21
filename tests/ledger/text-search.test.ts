import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { searchText, type TextHit } from "../../srcs/ledger/text-search";

/** A ledger from several modules; `main.hueke` is the root. */
function ledgerOf(files: Readonly<Record<string, string>>): Hueke {
  const hueke = new Hueke();
  for (const [path, text] of Object.entries(files)) hueke.load(path, parse(path, text));
  hueke.init("main.hueke");
  return hueke;
}

/** A line as shown, with its matches in brackets. */
const marked = (h: TextHit): string => {
  let out = "";
  let at = 0;
  for (const [start, end] of h.marks) {
    out += `${h.text.slice(at, start)}[${h.text.slice(start, end)}]`;
    at = end;
  }
  return out + h.text.slice(at);
};

const FILES = {
  "main.hueke": `option timezone Asia/Taipei
include 2026.hueke

2026-10-11 * "Taxi" ; taxi home
    Expenses:Transport    300 NTD
    Assets:Cash
`,
  "2026.hueke": `2026-10-12 * "Lunch"
    Expenses:Food    180 NTD ; TAXI money
    Assets:Cash
`,
  "other.hueke": `2026-10-13 * "Taxi"\n`,
};

describe("searchText", () => {
  it("finds the lines with the search, ignoring case, by module in module order", () => {
    const found = searchText(ledgerOf(FILES), " taxi ");
    expect(found.map((f) => [f.path, f.hits.map((h) => [h.line, h.column, marked(h)])])).toEqual([
      ["main.hueke", [[4, 15, '2026-10-11 * "[Taxi]" ; [taxi] home']]],
      ["2026.hueke", [[2, 32, "…180 NTD ; [TAXI] money"]]],
    ]);
  });

  it("finds the lines of a group ledger that a shared account refers to", () => {
    const hueke = ledgerOf({
      "main.hueke": `account-root Shared shared
account Shared:Trip
    source trip.hueke as trip
    self @ME
include 2026.hueke
`,
      "trip.hueke": `module shared
    share @ME 1

2026-10-12 * "Ramen"
    Expenses:Food    180 NTD
    Assets:Cash
`,
      "2026.hueke": "; ramen\n",
    });
    expect(searchText(hueke, "ramen").map((f) => [f.path, f.hits.map(marked)])).toEqual([
      ["trip.hueke", ['2026-10-12 * "[Ramen]"']],
      ["2026.hueke", ["; [ramen]"]],
    ]);
  });

  it("finds nothing for an empty search, and takes the search as it is written", () => {
    const hueke = ledgerOf({ "main.hueke": "; a.b (c)\n; axb\n" });
    expect(searchText(hueke, "  ")).toEqual([]);
    expect(searchText(hueke, "a.b").flatMap((f) => f.hits.map(marked))).toEqual(["; [a.b] (c)"]);
    expect(searchText(hueke, "(c)").flatMap((f) => f.hits.map(marked))).toEqual(["; a.b [(c)]"]);
  });

  it("shows a long line from a little before its first match", () => {
    const line = `    ; ${"x".repeat(40)} 🍜 noodles and more noodles`;
    const [hit] = searchText(ledgerOf({ "main.hueke": `${line}\n` }), "NOODLES")[0]?.hits ?? [];
    expect(hit && marked(hit)).toBe("…xxxxxxxx 🍜 [noodles] and more [noodles]");
    expect(hit?.column).toBe(line.indexOf("noodles") + 1);
  });

  it("starts a long line at a word when one starts a little before the match", () => {
    const line = "2026-10-01 pad Assets:Bank:Checking 50,000 NTD pad -> Equity:Opening";
    const [hit] = searchText(ledgerOf({ "main.hueke": `${line}\n` }), "ntd")[0]?.hits ?? [];
    expect(hit && marked(hit)).toBe("…Assets:Bank:Checking 50,000 [NTD] pad -> Equity:Opening");
  });

  it("shows an indented line whole when its first word starts a little before the match", () => {
    const line = "    Liabilities:CreditCard:Cathay:Visa    100 NTD";
    const [hit] = searchText(ledgerOf({ "main.hueke": `${line}\n` }), "visa")[0]?.hits ?? [];
    expect(hit && marked(hit)).toBe("Liabilities:CreditCard:Cathay:[Visa]    100 NTD");
  });
});
