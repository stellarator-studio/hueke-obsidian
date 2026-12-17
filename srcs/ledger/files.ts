// The files of a ledger as a tree of includes (hueke docs/core/modules.md, "Modules and
// `include`"): the root, and under each module the modules it includes, in written order. A module
// stands under the `include` that first reaches it, as in Core's module order, so each appears
// once; a later `include` of it is module.duplicate and is not listed. An `include` of a module
// that was not loaded (module.missing) is listed as missing, at its line; one whose path cannot be
// used (path.invalid, path.outside-root) is only a diagnostic.
//
// The group ledgers the root's shared accounts refer to (hueke docs/core/group-ledgers.md) stand
// under the root at their accounts' declarations, marked as group ledgers; one that was not loaded
// (shared.unknown-module) is listed as missing, at its account. As in Core (docs/core/modules.md,
// "Referenced modules"), a module that is both included and referred to, or referred to twice, is
// neither (module.duplicate); an included group ledger is not included (include.module-file); and
// a referred module that does not start with its `module` declaration is not read
// (module.missing-declaration). None of them is listed. A root that is a group ledger on its own
// is marked as one; it includes nothing, so its `include` lines are not listed.

import {
  resolvePath,
  type Hueke,
  type ModuleData,
  type SourcePath,
  type SourceSpan,
} from "@hueke/hueke";
import { isGroupModule } from "./groups";
import { accountIndex, perLedger } from "./memo";
import { placeOf, type Place } from "./place";

export type FileNode =
  | {
      readonly path: SourcePath;
      readonly missing: false;
      /** How many transactions the module writes, not counting those Core generates. */
      readonly transactions: number;
      readonly children: readonly FileNode[];
      /** A group ledger: one that a shared account refers to, or the root on its own. */
      readonly group?: true;
    }
  | {
      readonly path: SourcePath;
      readonly missing: true;
      /** The `include` line that names it, or the shared account that refers to it. */
      readonly place: Place;
      readonly group?: true;
    };

/** How many transactions a module writes. */
export const countTransactions = (module: ModuleData): number =>
  module.items.filter((i) => i.kind === "transaction").length;

/** The root's tree, or none when the root was not loaded. */
export const fileTree = perLedger((ledger: Hueke): readonly FileNode[] => {
  const seen = new Set<SourcePath>();
  // The modules Core joined to the ledger, and every path an include of theirs names.
  const joined = new Set(ledger.modules);
  const included = new Set<SourcePath>();
  for (const path of ledger.modules)
    for (const item of ledger.data.get(path)?.items ?? [])
      if (item.kind === "include") {
        const r = resolvePath(path, item.args[0] ?? "");
        if ("path" in r) included.add(r.path);
      }
  // How many shared accounts refer to each path.
  const referred = new Map<SourcePath, number>();
  for (const a of ledger.accounts) {
    if (a.shared === undefined) continue;
    const r = resolvePath(ledger.root, a.shared.source);
    if ("path" in r) referred.set(r.path, (referred.get(r.path) ?? 0) + 1);
  }
  /** A file that is not loaded, at the line that names it. */
  const missingNode = (
    path: SourcePath,
    from: SourcePath,
    span: SourceSpan | undefined,
    group: boolean,
  ): FileNode => ({
    path,
    missing: true,
    place: placeOf(ledger, from, span) ?? { source: from },
    ...(group && { group: true }),
  });
  const node = (path: SourcePath, module: ModuleData): FileNode => {
    seen.add(path);
    const children: FileNode[] = [];
    // A root that is a group ledger includes nothing: Core rejects its `include` lines.
    const group = path === ledger.root && isGroupModule(module);
    for (const item of module.items) {
      if (item.kind === "account" && path === ledger.root) {
        const group = groupNode(path, item.args[0] ?? "", item.span);
        if (group) children.push(group);
      }
      if (item.kind !== "include" || group) continue;
      const resolved = resolvePath(path, item.args[0] ?? "");
      if (!("path" in resolved)) continue;
      const next = ledger.data.get(resolved.path);
      if (next === undefined) children.push(missingNode(resolved.path, path, item.span, false));
      else if (joined.has(resolved.path) && !seen.has(resolved.path))
        children.push(node(resolved.path, next));
    }
    const transactions = countTransactions(module);
    return { path, missing: false, transactions, children, ...(group && { group }) };
  };
  /** The group ledger of a shared account declared in the root, at that declaration. */
  const groupNode = (
    path: SourcePath,
    account: string,
    span: SourceSpan | undefined,
  ): FileNode | undefined => {
    const declared = accountIndex(ledger).get(account);
    // Only the declaration that took effect: a later one of the same account is a duplicate.
    if (declared?.shared === undefined || declared.span !== span) return undefined;
    const resolved = resolvePath(path, declared.shared.source);
    if (!("path" in resolved)) return undefined;
    if (referred.get(resolved.path) !== 1 || included.has(resolved.path)) return undefined;
    const module = ledger.data.get(resolved.path);
    if (module === undefined) return missingNode(resolved.path, path, span, true);
    if (seen.has(resolved.path) || !isGroupModule(module)) return undefined;
    seen.add(resolved.path);
    const transactions = countTransactions(module);
    return { path: resolved.path, missing: false, transactions, children: [], group: true };
  };
  const root = ledger.data.get(ledger.root);
  return root === undefined ? [] : [node(ledger.root, root)];
});
