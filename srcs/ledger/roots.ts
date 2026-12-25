// Which .hueke files are ledger roots. The scope is a list of vault paths, folders or files: a
// file in it is a root; in a folder, every .hueke file that no other file there includes is a
// root. An empty scope is the whole vault. A group ledger that a shared account refers to with
// `source` counts as included; one that nothing refers to is a root of its own (hueke
// docs/core/group-ledgers.md, "A group ledger on its own").

import { referencedSources, type ModuleData, type SourcePath } from "@hueke/hueke";

/** The scope entries of the setting text: one path per line, without leading or trailing "/". */
export function scopeEntries(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\/+|\/+$/g, ""))
    .filter((line) => line !== "");
}

/** Whether a vault path is in the scope: one of its files, or inside one of its folders. */
export function inScope(path: SourcePath, entries: readonly string[]): boolean {
  return entries.length === 0 || entries.some((e) => path === e || path.startsWith(`${e}/`));
}

/** The setting text with the entries for a file or folder naming its new path. */
export function renamedScope(text: string, old: string, path: string): string {
  return text
    .split("\n")
    .map((line) => (scopeEntries(line)[0] === old ? path : line))
    .join("\n");
}

/**
 * The roots among the modules of the scope, sorted. A scope entry naming a module is a root even
 * when another module includes it or refers to it.
 */
export function findRoots(
  modules: ReadonlyMap<SourcePath, ModuleData>,
  entries: readonly string[],
): SourcePath[] {
  const files = entries.filter((e) => modules.has(e));
  const folders = entries.length === 0 ? [""] : entries.filter((e) => !modules.has(e));
  const included = new Set<SourcePath>();
  for (const [path, module] of modules)
    for (const next of referencedSources(path, module).paths) included.add(next);
  const roots = new Set(files);
  for (const path of modules.keys())
    if (!included.has(path) && folders.some((f) => f === "" || path.startsWith(`${f}/`)))
      roots.add(path);
  return [...roots].sort();
}
