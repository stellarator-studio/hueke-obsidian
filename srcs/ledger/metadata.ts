// What a ledger declares of its metadata keys: the type of their values and the names to show
// (hueke docs/core/metadata.md). Whether a value fits its key's type is asked of Core.

import { check, Hueke, parse, serialize, type MetadataKey } from "@hueke/hueke";
import { metaRecord } from "./lines";
import { perLedger } from "./memo";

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
