// What a ledger declares of its metadata keys: the type of their values and the names to show
// (hueke docs/core/metadata.md); and the values it writes for one. Whether a value fits its key's
// type is asked of Core.

import {
  check,
  Hueke,
  parse,
  serialize,
  type Diagnostic,
  type MetadataKey,
  type MetadataType,
} from "@hueke/hueke";
import { metaRecord } from "./lines";
import { perLedger, perLedgerKey } from "./memo";
import { writtenCounts } from "./order";
import { diagnosticsAt, metadataPlace, type Place } from "./place";

/** Every type a key can be declared with, in Core's order. */
export const METADATA_TYPES: readonly MetadataType[] = ["date", "number", "file", "url", "choice"];

const keyIndex = perLedger(
  (ledger: Hueke): ReadonlyMap<string, MetadataKey> =>
    new Map(ledger.metadataKeys.map((k) => [k.key, k])),
);

/**
 * What the ledger says of a key written in the module at `source`. A group ledger has keys of its
 * own, which Core does not give: of its modules' keys, only a built-in one is known.
 */
export function metadataKey(ledger: Hueke, source: string, key: string): MetadataKey | undefined {
  if (!ledger.modules.includes(source)) return BUILTIN.get(key);
  return keyIndex(ledger).get(key);
}

/** The keys with a type in every ledger, as one that declares nothing has them. */
const BUILTIN: ReadonlyMap<string, MetadataKey> = (() => {
  const empty = new Hueke();
  empty.load("empty.hueke", parse("empty.hueke", ""));
  empty.init("empty.hueke");
  return new Map(empty.metadataKeys.map((k) => [k.key, k]));
})();

/** The name of a key to show: the one declared, else the key. */
export const metadataName = (ledger: Hueke, source: string, key: string): string =>
  metadataKey(ledger, source, key)?.displayName ?? key;

/** The type a key has in every ledger, without a declaration. */
export const builtinType = (key: string): MetadataType | undefined => BUILTIN.get(key)?.type;

/** Whether the values of a key name files. */
export const isFileKey = (ledger: Hueke, source: string, key: string): boolean =>
  metadataKey(ledger, source, key)?.type === "file";

/** The settings and the metadata keys the root declares, as written there. */
const declarations = perLedger((ledger: Hueke): string => {
  const root = ledger.data.get(ledger.root);
  return (root?.items ?? [])
    .flatMap((i) =>
      (i.kind === "option" || i.kind === "metadata") && i.span
        ? [root?.text.slice(i.span.start, i.span.end) ?? ""]
        : [],
    )
    .join("\n");
});

/**
 * The declared key a value written in the module at `source` does not fit; undefined when it fits,
 * or the key has no type.
 */
export function misfit(
  ledger: Hueke,
  source: string,
  key: string,
  value: string,
): MetadataKey | undefined {
  const declared = metadataKey(ledger, source, key);
  if (declared?.type === undefined) return undefined;
  // The module itself is the root, so a path is read from its folder.
  const trial = new Hueke();
  // Another ledger's module has not these declarations.
  const before = ledger.modules.includes(source) ? `${declarations(ledger)}\n` : "";
  trial.load(source, parse(source, before + serialize(ledger, metaRecord(key, value))));
  trial.init(source);
  return check(trial).some(
    (d) => d.code === "metadata.invalid-value" && (d.span?.start ?? 0) >= before.length,
  )
    ? declared
    : undefined;
}

/** A value written for a key, and how many times. */
export interface WrittenValue {
  readonly value: string;
  readonly count: number;
  /** Whether it does not fit the key's type; not told of a file: its path depends on its module. */
  readonly misfit: () => boolean;
}

export interface MetadataDetails {
  readonly key: MetadataKey;
  /** Where it is declared; absent for a key without a declaration. */
  readonly place?: Place;
  /** Whether every ledger has it. */
  readonly builtin: boolean;
  /** The values written on transactions and postings, those written most first. */
  readonly values: readonly WrittenValue[];
  /** How many times the key is written on them, as the catalog counts. */
  readonly count: number;
  /** The diagnostics Core reports on its declaration. */
  readonly diagnostics: readonly Diagnostic[];
}

/** Works it out when first asked, and keeps it: each asks Core to read a ledger. */
function once(work: () => boolean): () => boolean {
  let known: boolean | undefined;
  return () => (known ??= work());
}

const writtenValues = perLedgerKey((ledger: Hueke, key: string): readonly WrittenValue[] => {
  const of = (meta: Readonly<Record<string, string>>): string[] =>
    Object.entries(meta).flatMap(([k, value]) => (k === key ? [value] : []));
  const counts = writtenCounts(
    ledger,
    (tx) => of(tx.meta),
    (p) => of(p.meta),
  );
  // What only a group ledger writes is under its own declarations, not these.
  const own = new Set<string>();
  for (const tx of ledger.transactions)
    if (ledger.modules.includes(tx.source))
      for (const { meta } of [tx, ...tx.postings]) for (const value of of(meta)) own.add(value);
  const checked = metadataKey(ledger, ledger.root, key)?.type !== "file";
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({
      value,
      count,
      misfit: once(
        () => checked && own.has(value) && misfit(ledger, ledger.root, key, value) !== undefined,
      ),
    }));
});

/** The details of a key, or undefined when the ledger neither declares nor uses it. */
export function metadataDetails(
  ledger: Hueke,
  diagnostics: readonly Diagnostic[],
  key: string,
): MetadataDetails | undefined {
  const known = metadataKey(ledger, ledger.root, key);
  const values = writtenValues(ledger, key);
  if (!known && values.length === 0) return undefined;
  const place = known && metadataPlace(ledger, known);
  return {
    key: known ?? { key, meta: {} },
    ...(place && { place }),
    builtin: BUILTIN.has(key),
    values,
    count: values.reduce((n, v) => n + v.count, 0),
    diagnostics: place ? diagnosticsAt(diagnostics, place.source, known.span) : [],
  };
}
