import type { PostingChild } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  editedLines,
  isBlankLine,
  lineFigure,
  linesOf,
  NO_LINE,
  type LineParts,
} from "../../srcs/ledger/breakdown-lines";
import { record } from "../helpers";

/** What is under a posting with these lines, as written. */
function children(...lines: readonly string[]): readonly PostingChild[] {
  const [first] = record(
    `2026-10-11\n    Expenses:Food  120 NTD\n${lines.map((l) => `        ${l}\n`).join("")}    Assets:Cash\n`,
  ).postings;
  return first?.lines ?? [];
}

/** The parts a form has of one line. */
const partsOf = (line: string, turned = false): LineParts | undefined =>
  linesOf(children(line), turned)[0]?.parts;

/** Each breakdown line as `name: figure`, and the kind of any other. */
const read = (lines: readonly PostingChild[]): string[] =>
  lines.map((l) => (l.kind === "breakdown" ? `${l.name}: ${l.figure ?? ""}`.trim() : l.kind));

const TEA = "- Tea  3 cups * 40 NTD = 120 NTD";

describe("linesOf", () => {
  it.each<readonly [string, Partial<LineParts>]>([
    [TEA, { quantity: "3 cups", price: "40 NTD", total: "120 NTD" }],
    ["- Tea  3 * 40 NTD", { quantity: "3", price: "40 NTD" }],
    ["- Tea  3 cups", { quantity: "3 cups" }],
    ["- Tea  = 120 NTD", { total: "120 NTD" }],
    ["- Tea", {}],
  ])("splits %s into its parts", (line, parts) => {
    expect(partsOf(line)).toEqual({ ...NO_LINE, name: "Tea", ...parts });
  });

  it("turns the sign of money, not of the quantity, where the page shows it turned", () => {
    expect(partsOf("- Tea  3 cups * 40 NTD = 120 NTD", true)).toEqual({
      name: "Tea",
      quantity: "3 cups",
      price: "-40 NTD",
      total: "-120 NTD",
    });
    expect(partsOf("- Refund  = -20 NTD", true)?.total).toBe("20 NTD");
  });

  it("leaves out the notes under the posting", () => {
    expect(linesOf(children("; by card", TEA, ";; receipt: 12"), false)).toHaveLength(1);
  });
});

describe("lineFigure", () => {
  it("is what the parts were read from, with their signs turned or not", () => {
    for (const figure of ["3 cups * 40 NTD = 120 NTD", "3 * 40 NTD", "3 cups", "= 120 NTD", ""])
      for (const turned of [false, true]) {
        const parts = partsOf(`- Tea  ${figure}`.trim(), turned);
        expect(parts && lineFigure(parts, turned)).toBe(figure);
      }
  });
});

describe("editedLines", () => {
  it.each([false, true])("leaves lines not changed exactly as written, turned: %s", (turned) => {
    const written = children("; by card", TEA, "- Cake  = 40 NTD  ; sweet", ";; receipt: 12");
    const lines = editedLines(written, linesOf(written, turned), turned);
    expect(lines).toHaveLength(written.length);
    lines.forEach((line, i) => {
      expect(line).toBe(written[i]);
    });
  });

  it("changes a line in its place, keeping the comment at its end", () => {
    const written = children("; by card", `${TEA}  ; hot`, "- Cake  = 40 NTD");
    const lines = linesOf(written, true);
    const [tea] = lines;
    if (!tea) throw new Error("no line");
    tea.parts = { ...tea.parts, price: "-50 NTD", total: "-150 NTD" };
    const edited = editedLines(written, lines, true);
    expect(read(edited)).toEqual(["note", "Tea: 3 cups * 50 NTD = 150 NTD", "Cake: = 40 NTD"]);
    expect(edited[1]).toMatchObject({ trailer: { kind: "comment", text: "hot" } });
    expect(edited[2]).toBe(written[2]);
  });

  it("takes away a line emptied, and writes new ones last", () => {
    const written = children(TEA, "- Cake  = 40 NTD");
    const lines = linesOf(written, false);
    const [tea] = lines;
    if (!tea) throw new Error("no line");
    tea.parts = NO_LINE;
    lines.push({ parts: NO_LINE }, { parts: { ...NO_LINE, name: "Pie", total: "80 NTD" } });
    expect(read(editedLines(written, lines, false))).toEqual(["Cake: = 40 NTD", "Pie: = 80 NTD"]);
  });

  it("writes a line of a name alone without a figure", () => {
    const [line] = editedLines([], [{ parts: { ...NO_LINE, name: "Tea" } }], true);
    expect(line).toEqual({ kind: "breakdown", name: "Tea" });
  });
});

describe("isBlankLine", () => {
  it("is so only with nothing in any part", () => {
    expect(isBlankLine({ parts: NO_LINE })).toBe(true);
    for (const part of ["name", "quantity", "price", "total"] as const)
      expect(isBlankLine({ parts: { ...NO_LINE, [part]: "x" } })).toBe(false);
  });
});
