// One ledger file as its reading view lists it: the directives in written order, and what the
// ledger made of each when the file is part of a loaded ledger, such as the transaction a block
// became or a Balance's check. Everything shown is as written or as Core gives it; nothing here
// works out an accounting result.

import {
  position,
  referencedSources,
  resolvePath,
  type Balance,
  type BalanceCheck,
  type DeclarationKind,
  type Diagnostic,
  type Hueke,
  type ItemData,
  type ModuleData,
  type SourcePath,
  type Transaction,
} from "@hueke/hueke";
import { balanceCheck } from "./assertions";
import { perLedger } from "./memo";
import { accountPlace, type Place } from "./place";
import { dateOf } from "./timeline";

/** What a directive is: a record, or the keyword of a declaration. */
export type DirectiveKind = "transaction" | "balance" | "price" | DeclarationKind;

/** The kinds in the order the reading view counts them: declarations first, then records. */
const DIRECTIVE_KINDS: readonly DirectiveKind[] = [
  "module",
  "option",
  "include",
  "account-root",
  "commodity",
  "account",
  "entity",
  "metadata",
  "schedule",
  "installment",
  "rule",
  "transaction",
  "balance",
  "price",
];

/** One directive of the file. */
export interface Directive {
  readonly item: ItemData;
  /** 1-based line of its first line; 0 for a directive without a place. */
  readonly line: number;
  /** Its block as written, without the line break after it. */
  readonly text: string;
  /** The transaction the ledger made of it. */
  readonly transaction?: Transaction;
  /** The Balance the ledger made of it, and Core's check of it. */
  readonly balance?: Balance;
  readonly check?: BalanceCheck;
  /** The diagnostics reported within its block. */
  readonly diagnostics: readonly Diagnostic[];
}

/** A file the module brings in: its path as written, resolved when it resolves, and where. */
export interface Included {
  readonly written: string;
  readonly path?: SourcePath;
  readonly line: number;
}

export interface ModuleView {
  readonly path: SourcePath;
  readonly module: ModuleData;
  readonly directives: readonly Directive[];
  /** How many directives of each kind, in `DIRECTIVE_KINDS` order, without kinds it has none of. */
  readonly counts: readonly (readonly [DirectiveKind, number])[];
  /** The first and last date its transactions are written with, as written. */
  readonly dates?: { readonly first: string; readonly last: string };
  readonly includes: readonly Included[];
  /**
   * Where another module of the ledger brings this one in: the `include` line, or only the module
   * when it refers to it otherwise, such as a shared account's `source`.
   */
  readonly includedBy: readonly Place[];
}

/**
 * A module on its own, or as part of `ledger`, given as the ledger read it (`ledger.data`): the
 * records the ledger made from its directives are found through them.
 */
export function moduleView(
  path: SourcePath,
  module: ModuleData,
  ledger?: Hueke,
  diagnostics: readonly Diagnostic[] = module.diagnostics,
): ModuleView {
  const found = ledger ? records(ledger) : undefined;
  const mine = diagnostics.filter((d) => d.source === path);
  const directives = module.items.map((item): Directive => {
    const span = item.span;
    const balance = found?.balances.get(item);
    const transaction = found?.transactions.get(item);
    const check = ledger && balance ? balanceCheck(ledger, balance) : undefined;
    return {
      item,
      line: span ? position(module, span.start).line : 0,
      text: span ? module.text.slice(span.start, span.end).trimEnd() : "",
      ...(transaction && { transaction }),
      ...(balance && { balance }),
      ...(check && { check }),
      diagnostics: span
        ? mine.filter(
            (d) => d.span !== undefined && d.span.start >= span.start && d.span.start < span.end,
          )
        : [],
    };
  });

  const counts = new Map<DirectiveKind, number>();
  // By the local date each starts on: a week or a month as written does not compare with a date.
  let first: { readonly date: string; readonly start: string } | undefined;
  let last: typeof first;
  for (const { item, transaction } of directives) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    if (item.kind !== "transaction") continue;
    const date = dateOf(item.effective);
    const start = transaction?.effective.localDate ?? date;
    if (first === undefined || start < first.start) first = { date, start };
    if (last === undefined || start > last.start) last = { date, start };
  }

  const includes = directives.flatMap(({ item, line }): Included[] => {
    const [written] = item.kind === "include" ? item.args : [];
    if (written === undefined) return [];
    const resolved = resolvePath(path, written);
    return [{ written, line, ...("path" in resolved && { path: resolved.path }) }];
  });

  return {
    path,
    module,
    directives,
    counts: DIRECTIVE_KINDS.flatMap((k) => {
      const n = counts.get(k);
      return n === undefined ? [] : [[k, n] as const];
    }),
    ...(first !== undefined &&
      last !== undefined && {
        dates: { first: first.date, last: last.date },
      }),
    includes,
    includedBy: ledger ? includedBy(ledger, path) : [],
  };
}

/**
 * The transactions and Balances the ledger made from written records, by the record: Core links
 * each to the record it came from (`origin`); generated ones, such as a pad's, have none.
 */
const records = perLedger((ledger: Hueke) => ({
  transactions: new Map<ItemData, Transaction>(
    ledger.transactions.flatMap((t) => (t.origin ? [[t.origin, t] as const] : [])),
  ),
  balances: new Map<ItemData, Balance>(
    ledger.balances.flatMap((b) => (b.origin ? [[b.origin, b] as const] : [])),
  ),
}));

/**
 * Where the other modules of the ledger bring `path` in: the `include` line naming it, or the
 * declaration of a shared account whose `source` refers to it, which is in the root module (hueke
 * docs/core/modules.md, "Referenced modules").
 */
function includedBy(ledger: Hueke, path: SourcePath): Place[] {
  const names = (from: SourcePath, written: string | undefined): boolean => {
    if (written === undefined) return false;
    const resolved = resolvePath(from, written);
    return "path" in resolved && resolved.path === path;
  };
  const out: Place[] = [];
  for (const [from, data] of ledger.data) {
    if (from === path || !referencedSources(from, data).paths.includes(path)) continue;
    const line = data.items.find((i) => i.kind === "include" && names(from, i.args[0]))?.span;
    const shared =
      line || from !== ledger.root
        ? undefined
        : ledger.accounts.find((a) => a.shared && names(from, a.shared.source));
    const place = line
      ? { source: from, ...position(data, line.start) }
      : shared && accountPlace(ledger, shared);
    out.push(place ?? { source: from });
  }
  return out;
}
