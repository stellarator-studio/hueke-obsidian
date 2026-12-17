// The breakdown lines of a posting as a form holds them, each in its parts, and back into the
// lines as written: what was there keeps its place, changed or not. Draws nothing.

import type { PostingChild } from "@hueke/hueke";
import { turnedNumber } from "./input";

type BreakdownLine = Extract<PostingChild, { kind: "breakdown" }>;

/** The parts of a breakdown line, as text; each but the name may be empty. */
export interface LineParts {
  readonly name: string;
  /** With its unit, if any, such as `3 cups`. */
  readonly quantity: string;
  readonly price: string;
  readonly total: string;
}

/** One breakdown line of a form; without a name, one taken away or not typed yet. */
export interface LineInput {
  parts: LineParts;
  /** The line it started from, whose place it keeps. */
  readonly origin?: BreakdownLine;
}

export const NO_LINE: LineParts = { name: "", quantity: "", price: "", total: "" };

/** Whether there is nothing in a line, which is then not written. */
export const isBlankLine = (l: LineInput): boolean => Object.values(l.parts).every((x) => x === "");

/** A line in its parts; `turned` gives money the sign the page shows it with. */
function partsOf(line: BreakdownLine, turned: boolean): LineParts {
  const figure = line.figure ?? "";
  const eq = figure.indexOf("=");
  const left = eq < 0 ? figure : figure.slice(0, eq);
  const times = left.search(/[*×]/);
  const money = (text: string): string => (turned ? turnedNumber(text.trim()) : text.trim());
  return {
    name: line.name,
    quantity: (times < 0 ? left : left.slice(0, times)).trim(),
    price: times < 0 ? "" : money(left.slice(times + 1)),
    total: eq < 0 ? "" : money(figure.slice(eq + 1)),
  };
}

/** A line's parts with the sign of its money turned. */
export const turnedLine = (parts: LineParts): LineParts => ({
  ...parts,
  price: turnedNumber(parts.price),
  total: turnedNumber(parts.total),
});

/** The breakdown lines of a posting, for a form to change. */
export function linesOf(children: readonly PostingChild[], turned: boolean): LineInput[] {
  return children
    .filter((l) => l.kind === "breakdown")
    .map((line) => ({ parts: partsOf(line, turned), origin: line }));
}

/** The figure of a line as the ledger writes it: `3 cups * 40 NTD = 120 NTD`; empty for none. */
export function lineFigure(parts: LineParts, turned: boolean): string {
  const money = (text: string): string => (turned ? turnedNumber(text) : text);
  return [
    parts.quantity,
    ...(parts.price === "" ? [] : [`* ${money(parts.price)}`]),
    ...(parts.total === "" ? [] : [`= ${money(parts.total)}`]),
  ]
    .filter((x) => x !== "")
    .join(" ");
}

/** The lines under a posting with a form's breakdown: changed in their places, the new ones last. */
export function editedLines(
  children: readonly PostingChild[],
  lines: readonly LineInput[],
  turned: boolean,
): PostingChild[] {
  const write = ({ parts, origin }: LineInput): BreakdownLine => {
    if (origin && JSON.stringify(partsOf(origin, turned)) === JSON.stringify(parts)) return origin;
    const figure = lineFigure(parts, turned);
    return {
      kind: "breakdown",
      name: parts.name,
      ...(figure !== "" && { figure }),
      ...(origin?.trailer && { trailer: origin.trailer }),
    };
  };
  const there = lines.filter((l) => !isBlankLine(l));
  return [
    ...children.flatMap((child): PostingChild[] => {
      if (child.kind !== "breakdown") return [child];
      const line = there.find((l) => l.origin === child);
      return line ? [write(line)] : [];
    }),
    ...there.filter((l) => l.origin === undefined).map(write),
  ];
}
