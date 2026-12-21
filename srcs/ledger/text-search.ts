// A search of a ledger's text, line by line: Obsidian's own search reads only Markdown and canvas
// files, so the ledger's files are searched here: those the ledger's tree of files lists, in its
// order, which are the root, the files it includes and the group ledgers it refers to.

import type { Hueke, SourcePath } from "@hueke/hueke";
import { fileTree, type FileNode } from "./files";

/** A line with the search in it. */
export interface TextHit {
  /** 1-based. */
  readonly line: number;
  /** Where the first match starts in the line, 1-based, in UTF-16 code units as editors count. */
  readonly column: number;
  /**
   * The line to show: without the spaces around it, and when the first match is far into it,
   * from a little before the match, after an ellipsis.
   */
  readonly text: string;
  /** The matches in `text`, as start and end offsets, in order. */
  readonly marks: readonly (readonly [number, number])[];
}

export interface FileHits {
  readonly path: SourcePath;
  readonly hits: readonly TextHit[];
}

/** How far into a line the first match can be before the line is shown from near it. */
const LEAD = 24;
/** How much of the line is kept before the first match when it is shown from near it. */
const BEFORE = 12;
/** How far before the first match a word can start to be shown whole, such as an account. */
const WORD = 32;

/** The files of a tree that are loaded, in tree order. */
const pathsOf = (nodes: readonly FileNode[]): SourcePath[] =>
  nodes.flatMap((n) => (n.missing ? [] : [n.path, ...pathsOf(n.children)]));

/**
 * The lines of the ledger's files that have the search in them, ignoring case, by file; a file
 * without one is left out. The spaces around the search do not count; an empty search
 * finds nothing.
 */
export function searchText(ledger: Hueke, query: string): FileHits[] {
  const q = query.trim();
  if (q === "") return [];
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const files: FileHits[] = [];
  for (const path of pathsOf(fileTree(ledger))) {
    const text = ledger.data.get(path)?.text;
    if (text === undefined) continue;
    const hits: TextHit[] = [];
    text.split(/\r?\n/).forEach((line, i) => {
      const found = [...line.matchAll(pattern)].map(
        (m) => [m.index, m.index + m[0].length] as const,
      );
      const first = found[0];
      if (first === undefined) return;
      hits.push({ line: i + 1, column: first[0] + 1, ...shown(line, found) });
    });
    if (hits.length > 0) files.push({ path, hits });
  }
  return files;
}

/** A line as shown, with its matches moved to fit. */
function shown(
  line: string,
  found: readonly (readonly [number, number])[],
): Pick<TextHit, "text" | "marks"> {
  const trimmed = line.trimStart();
  let from = line.length - trimmed.length;
  const first = found[0]?.[0] ?? from;
  let prefix = "";
  if (first - from > LEAD) {
    const start = from;
    from = first - BEFORE;
    // At the start of a word when one starts not far before, such as an account's name.
    for (let k = from; k > first - WORD && k >= start; k--)
      if (k === start || /\s/.test(line.charAt(k - 1))) {
        from = k;
        break;
      }
    // Not in the middle of a character outside the BMP.
    if (/[\uDC00-\uDFFF]/.test(line.charAt(from))) from -= 1;
    while (from < first && /\s/.test(line.charAt(from))) from += 1;
    if (from > start) prefix = "…";
  }
  const text = prefix + line.slice(from).trimEnd();
  const shift = prefix.length - from;
  const marks = found
    .map(([s, e]) => [s + shift, Math.min(e + shift, text.length)] as const)
    .filter(([s, e]) => s < e);
  return { text, marks };
}
