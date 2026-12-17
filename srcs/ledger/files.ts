// The files of a ledger as a tree of includes (hueke docs/core/modules.md, "Modules and
// `include`"): the root, and under each module the modules it includes, in written order. A module
// stands under the `include` that first reaches it, as in Core's module order, so each appears
// once; a later `include` of it is module.duplicate and is not listed. An `include` of a module
// that was not loaded (module.missing) is listed as missing, at its line; one whose path cannot be
// used (path.invalid, path.outside-root) is only a diagnostic.

import { resolvePath, type Hueke, type ModuleData, type SourcePath } from "@hueke/hueke";
import { perLedger } from "./memo";
import { placeOf, type Place } from "./place";

export type FileNode =
  | {
      readonly path: SourcePath;
      readonly missing: false;
      /** How many transactions the module writes, not counting those Core generates. */
      readonly transactions: number;
      readonly children: readonly FileNode[];
    }
  | {
      readonly path: SourcePath;
      readonly missing: true;
      /** The `include` line that names it. */
      readonly place: Place;
    };

/** How many transactions a module writes. */
export const countTransactions = (module: ModuleData): number =>
  module.items.filter((i) => i.kind === "transaction").length;

/** The root's tree, or none when the root was not loaded. */
export const fileTree = perLedger((ledger: Hueke): readonly FileNode[] => {
  const seen = new Set<SourcePath>();
  const node = (path: SourcePath, module: ModuleData): FileNode => {
    seen.add(path);
    const children: FileNode[] = [];
    for (const item of module.items) {
      if (item.kind !== "include") continue;
      const resolved = resolvePath(path, item.args[0] ?? "");
      if (!("path" in resolved)) continue;
      const next = ledger.data.get(resolved.path);
      if (next === undefined)
        children.push({
          path: resolved.path,
          missing: true,
          place: placeOf(ledger, path, item.span) ?? { source: path },
        });
      else if (!seen.has(resolved.path)) children.push(node(resolved.path, next));
    }
    return { path, missing: false, transactions: countTransactions(module), children };
  };
  const root = ledger.data.get(ledger.root);
  return root === undefined ? [] : [node(ledger.root, root)];
});
