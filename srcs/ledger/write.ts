// Writing a ledger through Core's text patches (hueke docs/core/ledger.md, "Writing records"):
// the patches of one write grouped by file, each with the text they were made from, and what
// loading the result would report that the ledger does not report now. Draws nothing.

import {
  check,
  Hueke,
  parse,
  type Diagnostic,
  type TextPatch,
  type TransactionData,
} from "@hueke/hueke";
import { applyPatches } from "./patch";

/** One file's patches, all made from its text `base`. */
export interface FileEdit {
  readonly path: string;
  readonly base: string;
  readonly patches: readonly TextPatch[];
}

/** The patches by file, in the order the files first come, each with its module's text. */
export function fileEdits(ledger: Hueke, patches: readonly TextPatch[]): FileEdit[] {
  const byPath = new Map<string, TextPatch[]>();
  for (const p of patches) {
    const list = byPath.get(p.source);
    if (list) list.push(p);
    else byPath.set(p.source, [p]);
  }
  return [...byPath].map(([path, list]) => ({
    path,
    base: ledger.data.get(path)?.text ?? "",
    patches: list,
  }));
}

/**
 * The errors and warnings that loading the ledger with the edits applied would report and the
 * ledger does not: each kept once for every time the ledger lacks it, by severity, code and
 * message, since places move. Every module the ledger read is loaded again, the edited ones with
 * their new text.
 */
export function newProblems(
  ledger: Hueke,
  edits: readonly FileEdit[],
  before: readonly Diagnostic[],
  strict: boolean,
): Diagnostic[] {
  const trial = new Hueke(strict ? { strict: true } : {});
  const edited = new Map(edits.map((e) => [e.path, e]));
  for (const [path, module] of ledger.data) {
    const edit = edited.get(path);
    if (!edit) {
      trial.load(path, module);
      continue;
    }
    const text = applyPatches(module.text, edit.base, edit.patches);
    trial.load(path, text === undefined ? module : parse(path, text));
  }
  trial.init(ledger.root);
  const key = (d: Diagnostic): string => `${d.severity}\n${d.code}\n${d.message}`;
  const known = new Map<string, number>();
  for (const d of before) known.set(key(d), (known.get(key(d)) ?? 0) + 1);
  const out: Diagnostic[] = [];
  for (const d of check(trial)) {
    if (d.severity === "info") continue;
    const left = known.get(key(d)) ?? 0;
    if (left > 0) known.set(key(d), left - 1);
    else out.push(d);
  }
  return out;
}

/** Whether a transaction is written in one of the ledger's modules, so Core can change it. */
export function isWritable(
  ledger: Hueke,
  tx: { readonly source: string; readonly origin?: TransactionData },
): boolean {
  return tx.origin !== undefined && ledger.modules.includes(tx.source);
}

/**
 * The module records entered by hand are written to: the one a setting names, when the ledger has
 * it, else the root.
 */
export function targetFile(ledger: Hueke, setting: string): string {
  const named = setting.trim();
  return ledger.modules.includes(named) ? named : ledger.root;
}
