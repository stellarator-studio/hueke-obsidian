// The loaded ledgers, one per root, shared by every view. The platform lists and reads the ledger
// files and calls `schedule` when one changes; the store reloads and tells its listeners.

import { check, parse, type Diagnostic, type Hueke, type ModuleData } from "@hueke/hueke";
import { load, type Parsed } from "./load";
import { findRoots, inScope, scopeEntries } from "./roots";

const DELAY = 500; // ms after the last change before reloading

/** Whether a change to a file at this path can change a ledger. */
export function isLedgerPath(path: string): boolean {
  return path.endsWith(".hueke");
}

/** How the store reaches the ledger files of a platform: a vault, a folder, uploaded files. */
export interface LedgerFiles {
  /** The path of every ledger file there is. */
  list(): readonly string[];
  /** A file's text; undefined when there is no such file. */
  read(path: string): Promise<string | undefined>;
}

/** The settings that decide which ledgers there are and how they load. */
export interface LoadSettings {
  /** Where ledgers are looked for: paths of folders or files, one per line; empty is everywhere. */
  readonly scope: string;
  /** Load in strict mode (hueke docs/core/ledger.md, "Strict mode"). */
  readonly strict: boolean;
}

/** Why there is no ledger to show; the views put it into words. */
export type StoreProblem =
  | { readonly kind: "loading" }
  | { readonly kind: "none" }
  | { readonly kind: "failed"; readonly message: string };

export interface LedgerEntry {
  readonly root: string;
  readonly ledger: Hueke;
  readonly diagnostics: readonly Diagnostic[];
  /** Every module the ledger read. */
  readonly files: ReadonlySet<string>;
}

export class LedgerStore {
  ledgers: ReadonlyMap<string, LedgerEntry> = new Map();
  /** The roots whose ledger failed to load, with why; they are not in `ledgers`. */
  failures: ReadonlyMap<string, string> = new Map();
  /** Set while there is no ledger to show: loading, none found, or every ledger failed. */
  problem: StoreProblem | undefined = { kind: "loading" };
  #parsed: ReadonlyMap<string, Parsed> = new Map();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #generation = 0;
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly files: LedgerFiles,
    private readonly settings: () => LoadSettings,
  ) {}

  /** Calls `listener` after every reload; returns a function that stops it. */
  on(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Reloads after changes settle. */
  schedule(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.reload(), DELAY);
  }

  async reload(): Promise<void> {
    clearTimeout(this.#timer);
    const generation = ++this.#generation;
    const { scope, strict } = this.settings();
    try {
      const texts = new Map<string, string | undefined>();
      const read = async (path: string): Promise<string | undefined> => {
        if (!texts.has(path)) texts.set(path, await this.files.read(path));
        return texts.get(path);
      };
      // Parse every file of the scope to find the roots; the loads below reuse the parses.
      const entries = scopeEntries(scope);
      const parsed = new Map<string, Parsed>();
      for (const path of this.files.list())
        if (isLedgerPath(path) && inScope(path, entries)) {
          const text = await read(path);
          if (text === undefined) continue;
          const before = this.#parsed.get(path);
          parsed.set(path, before?.text === text ? before : { text, module: parse(path, text) });
        }
      const modules = new Map<string, ModuleData>([...parsed].map(([p, x]) => [p, x.module]));
      const ledgers = new Map<string, LedgerEntry>();
      const failures = new Map<string, string>();
      // Each ledger loads on its own, so one that fails leaves the others shown.
      for (const root of findRoots(modules, entries)) {
        try {
          const loaded = await load(root, read, { strict }, parsed);
          for (const [path, x] of loaded.parsed) parsed.set(path, x);
          ledgers.set(root, {
            root,
            ledger: loaded.ledger,
            diagnostics: check(loaded.ledger),
            files: new Set(loaded.parsed.keys()),
          });
        } catch (e) {
          failures.set(root, messageOf(e));
        }
      }
      if (generation !== this.#generation) return; // a newer reload has started
      this.#parsed = parsed;
      this.#set(ledgers, failures, problemOf(ledgers, failures));
    } catch (e) {
      if (generation !== this.#generation) return;
      this.#set(new Map(), new Map(), { kind: "failed", message: messageOf(e) });
    }
  }

  /** The ledger a file belongs to: the one it is the root of, else the first that reads it. */
  rootOf(path: string | undefined): string | undefined {
    if (path === undefined) return undefined;
    if (this.ledgers.has(path)) return path;
    return [...this.ledgers.values()].find((e) => e.files.has(path))?.root;
  }

  /** The diagnostics in one file, from every ledger that reads it, each once. */
  diagnosticsIn(path: string): Diagnostic[] {
    const seen = new Set<string>();
    const out: Diagnostic[] = [];
    for (const entry of this.ledgers.values())
      for (const d of entry.diagnostics) {
        if (d.source !== path) continue;
        const id = JSON.stringify([d.code, d.span, d.message]);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(d);
      }
    return out;
  }

  /** The text a module was parsed from, to tell whether an editor still shows the same text. */
  textOf(path: string): string | undefined {
    return this.#parsed.get(path)?.text;
  }

  dispose(): void {
    clearTimeout(this.#timer);
    this.#generation++;
    this.#listeners.clear();
  }

  #set(
    ledgers: ReadonlyMap<string, LedgerEntry>,
    failures: ReadonlyMap<string, string>,
    problem: StoreProblem | undefined,
  ): void {
    this.ledgers = ledgers;
    this.failures = failures;
    this.problem = problem;
    for (const listener of [...this.#listeners]) listener();
  }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Why there is no ledger to show, if there is none: every root failed, or none was found. */
function problemOf(
  ledgers: ReadonlyMap<string, LedgerEntry>,
  failures: ReadonlyMap<string, string>,
): StoreProblem | undefined {
  if (ledgers.size > 0) return undefined;
  if (failures.size === 0) return { kind: "none" };
  const message = [...failures].map(([root, m]) => `${root}: ${m}`).join("\n");
  return { kind: "failed", message };
}
