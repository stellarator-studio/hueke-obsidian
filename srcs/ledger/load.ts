// Loading a ledger from the vault: the root module and every module it includes, as the CLI does
// with --file and --root. The vault root is the ledger root, so a vault path is a logical path.

import { Hueke, parse, referencedSources, type ModuleData, type SourcePath } from "@hueke/hueke";

/** Reads one file; undefined when it does not exist or cannot be read. */
export type Read = (path: SourcePath) => Promise<string | undefined>;

export interface Parsed {
  readonly text: string;
  readonly module: ModuleData;
}

interface LoadOptions {
  readonly strict?: boolean;
  /** The time it is, or the day: periods are posted up to then. */
  readonly now?: string;
}

/**
 * Reads `root` and every module it includes, as parsed modules by logical path, without loading
 * them into a ledger; a module that cannot be read is left out. `read` gets the text of every
 * path asked for, undefined for one that could not be read. A module in `previous` whose text is
 * unchanged keeps its parse.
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
  const ledger = new Hueke({
    ...(options.strict === true && { strict: true }),
    ...(options.now !== undefined && { now: options.now }),
  });
  for (const [path, x] of parsed) ledger.load(path, x.module);
  ledger.init(root);
  return ledger;
}
