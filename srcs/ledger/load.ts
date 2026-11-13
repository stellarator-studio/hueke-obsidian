// Loading a ledger from the vault: the root module and every module it includes, as the CLI does
// with --file and --root. The vault root is the ledger root, so a vault path is a logical path.

import { Hueke, parse, referencedSources, type ModuleData, type SourcePath } from "@hueke/hueke";

/** Reads one file; undefined when it does not exist or cannot be read. */
export type Read = (path: SourcePath) => Promise<string | undefined>;

export interface Parsed {
  readonly text: string;
  readonly module: ModuleData;
}

export interface Loaded {
  readonly ledger: Hueke;
  /** Every module read, by logical path; reused by the next load while its text is unchanged. */
  readonly parsed: ReadonlyMap<SourcePath, Parsed>;
}

export interface LoadOptions {
  readonly strict?: boolean;
}

/**
 * Reads `root` and every module it includes, as parsed modules by logical path, without loading
 * them into a ledger; a module that cannot be read is left out. `reads` gets the text of every
 * path asked for, undefined for one that could not be read.
 */
export async function collect(
  root: SourcePath,
  read: Read,
  previous: ReadonlyMap<SourcePath, Parsed> = new Map(),
): Promise<ReadonlyMap<SourcePath, Parsed>> {
  const parsed = new Map<SourcePath, Parsed>();
  const queue = [root];
  const seen = new Set(queue);
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    const text = await read(path);
    if (text === undefined) continue;
    const before = previous.get(path);
    const entry = before?.text === text ? before : { text, module: parse(path, text) };
    parsed.set(path, entry);
    for (const next of referencedSources(path, entry.module).paths)
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  }
  return parsed;
}

/** Initializes a new ledger from collected modules; Core reports a missing one, the root too. */
export function initLedger(
  root: SourcePath,
  parsed: ReadonlyMap<SourcePath, Parsed>,
  options: LoadOptions = {},
): Hueke {
  const ledger = new Hueke(options.strict === true ? { strict: true } : {});
  for (const [path, x] of parsed) ledger.load(path, x.module);
  ledger.init(root);
  return ledger;
}

/**
 * Reads `root` and every module it includes, then initializes a new ledger. A module that cannot
 * be read is left out; Core reports module.missing, also for the root.
 */
export async function load(
  root: SourcePath,
  read: Read,
  options: LoadOptions = {},
  previous: ReadonlyMap<SourcePath, Parsed> = new Map(),
): Promise<Loaded> {
  const parsed = await collect(root, read, previous);
  return { ledger: initLedger(root, parsed, options), parsed };
}
