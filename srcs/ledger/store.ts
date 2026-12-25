// The ledgers, one per root, shared by every view. The platform lists and reads the ledger files
// and calls `schedule` when one changes; the store reloads and tells its listeners.
//
// Loading has two stages. Every file of the scope is parsed, which finds the roots, the files of
// each ledger and how many transactions it writes. A ledger is initialized only once something
// asks for it (`want`), such as a view showing it: a large ledger takes seconds to initialize,
// and most are never shown in a session.

import { check, parse, type Diagnostic, type Hueke, type ModuleData } from "@hueke/hueke";
import { dayIn } from "./calendar";
import { countTransactions } from "./files";
import { messageOf } from "./format";
import { collect, initLedger, type Parsed } from "./load";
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

/** A ledger as parsing finds it, before it is initialized. */
export interface LedgerRoot {
  readonly root: string;
  /** Every module the ledger reads. */
  readonly files: ReadonlySet<string>;
  /** How many transactions its modules write, not counting those Core generates. */
  readonly transactions: number;
}

/** An initialized ledger. */
export interface LedgerEntry {
  readonly root: string;
  readonly ledger: Hueke;
  readonly diagnostics: readonly Diagnostic[];
  /** Every module the ledger read. */
  readonly files: ReadonlySet<string>;
}

export class LedgerStore {
  /** Every root found, with its files; known once the files are parsed. */
  roots: ReadonlyMap<string, LedgerRoot> = new Map();
  /** The ledgers initialized, those asked for; a ledger never asked for is not here. */
  ledgers: ReadonlyMap<string, LedgerEntry> = new Map();
  /** The roots whose ledger failed to load, with why; they are not in `ledgers`. */
  failures: ReadonlyMap<string, string> = new Map();
  /** Set while there is no ledger to show: loading, none found, or reading the files failed. */
  problem: StoreProblem | undefined = { kind: "loading" };
  #parsed: ReadonlyMap<string, Parsed> = new Map();
  /** How each ledger was loaded, so a reload keeps a ledger none of whose files changed. */
  #loads: ReadonlyMap<string, LedgerLoad> = new Map();
  /** The roots asked for; each is initialized and kept current from then on. */
  readonly #wanted = new Set<string>();
  /** Whether a reload is running; a ledger asked for meanwhile is loaded by it. */
  #running = false;
  #timer: number | undefined;
  #generation = 0;
  /** The reload started last, which takes over from any before it. */
  #latest: Promise<void> = Promise.resolve();
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly files: LedgerFiles,
    private readonly settings: () => LoadSettings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Reloads when a ledger shown was loaded on another day, and its schedules post their periods. */
  checkDay(): void {
    if (this.#running) return;
    const now = this.now();
    if ([...this.ledgers.values()].some((e) => !isCurrent(e.ledger, now))) void this.reload();
  }

  /**
   * Calls `listener` after every reload that changed something; returns a function that stops
   * it.
   */
  on(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Reloads after changes settle. */
  schedule(): void {
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => void this.reload(), DELAY);
  }

  /**
   * Asks for a ledger to be initialized, such as one a view is about to show; the listeners hear
   * once it is. A root not found, or one asked for already, changes nothing.
   */
  want(root: string): void {
    // Until the first load ends, any root may yet be found.
    if (this.#wanted.has(root) || (!this.roots.has(root) && this.problem?.kind !== "loading"))
      return;
    this.#wanted.add(root);
    // A reload running loads it before it ends; else one starts.
    if (!this.#running && this.problem?.kind !== "loading") void this.reload();
  }

  /** Whether a ledger found has been asked for and is not loaded or failed yet. */
  loading(root: string): boolean {
    return (
      this.problem?.kind === "loading" ||
      (this.roots.has(root) &&
        this.#wanted.has(root) &&
        !this.ledgers.has(root) &&
        !this.failures.has(root))
    );
  }

  /**
   * Reads the ledger files again: parses what changed, finds the roots, and loads the ledgers
   * asked for whose files changed. A ledger none of whose files changed is kept, unless `fresh`,
   * as when the user asks to reload.
   *
   * A reload started while one runs takes over from it: the promise of either ends with the last
   * one, so whoever waits for it finds the files as they were when asking, or newer.
   */
  reload(fresh = false): Promise<void> {
    const run: Promise<void> = this.#reload(fresh).then(() =>
      this.#latest === run ? undefined : this.#latest,
    );
    this.#latest = run;
    return run;
  }

  async #reload(fresh: boolean): Promise<void> {
    window.clearTimeout(this.#timer);
    const generation = ++this.#generation;
    this.#running = true;
    const { scope, strict } = this.settings();
    const now = this.now();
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
      const roots = new Map<string, LedgerRoot>();
      const collected = new Map<string, ReadonlyMap<string, Parsed>>();
      const reads = new Map<string, Map<string, string | undefined>>();
      for (const root of findRoots(modules, entries)) {
        // Every file the ledger asks for, missing ones too: one that appears changes the ledger.
        const asked = new Map<string, string | undefined>();
        const files = await collect(
          root,
          async (path) => {
            const text = await read(path);
            asked.set(path, text);
            return text;
          },
          parsed,
        );
        for (const [path, x] of files) parsed.set(path, x);
        collected.set(root, files);
        reads.set(root, asked);
        let transactions = 0;
        for (const x of files.values()) transactions += countTransactions(x.module);
        roots.set(root, { root, files: new Set(files.keys()), transactions });
      }
      if (generation !== this.#generation) return; // a newer reload has started
      this.#parsed = parsed;
      const rootsChanged = !sameRoots(this.roots, roots);
      this.roots = roots;
      const problem: StoreProblem | undefined = roots.size === 0 ? { kind: "none" } : undefined;
      const problemChanged = this.problem?.kind !== problem?.kind;
      this.problem = problem;

      // The ledgers kept as they were, and those to load again, of the roots asked for. One loaded
      // again stays shown as it was until its new load is done, so a view never blinks to loading.
      // A ledger that failed is tried again only when its files changed, as one loaded is.
      const ledgers = new Map<string, LedgerEntry>();
      const failures = new Map<string, string>();
      const loads = new Map<string, LedgerLoad>();
      const pending: string[] = [];
      for (const root of this.#wanted) {
        if (!roots.has(root)) continue;
        const before = this.#loads.get(root);
        const asked = reads.get(root) ?? new Map<string, string | undefined>();
        if (
          !fresh &&
          before?.strict === strict &&
          sameReads(before.reads, asked) &&
          (!before.entry || isCurrent(before.entry.ledger, now))
        ) {
          if (before.entry) ledgers.set(root, before.entry);
          if (before.failure !== undefined) failures.set(root, before.failure);
          loads.set(root, before);
        } else {
          pending.push(root);
          // Until its new load is done, the views keep what they showed, or why it failed.
          const shown = this.ledgers.get(root);
          if (shown) ledgers.set(root, shown);
          const failed = this.failures.get(root);
          if (failed !== undefined) failures.set(root, failed);
        }
      }
      this.#loads = loads;
      if (
        rootsChanged ||
        problemChanged ||
        !sameEntries(this.ledgers, ledgers) ||
        !sameFailures(this.failures, failures)
      )
        this.#set(ledgers, failures);

      // One ledger at a time, each shown once it is loaded; one asked for meanwhile joins.
      for (;;) {
        // Those asked for meanwhile: neither loaded nor failed yet.
        const root =
          pending.shift() ??
          [...this.#wanted].find(
            (r) => roots.has(r) && !this.ledgers.has(r) && !this.failures.has(r),
          );
        if (root === undefined) break;
        // Let the views draw that it is loading before the work that blocks them.
        await nextFrame();
        if (generation !== this.#generation) return;
        const files = collected.get(root) ?? new Map<string, Parsed>();
        const next = new Map(this.ledgers);
        const failed = new Map(this.failures);
        try {
          const ledger = initLedger(root, files, { strict, now: now.toISOString() });
          const entry: LedgerEntry = {
            root,
            ledger,
            diagnostics: check(ledger),
            files: new Set(files.keys()),
          };
          next.set(root, entry);
          failed.delete(root);
          this.#remember(root, { entry, strict, reads: reads.get(root) ?? new Map() });
        } catch (e) {
          const failure = messageOf(e);
          next.delete(root);
          failed.set(root, failure);
          this.#remember(root, { failure, strict, reads: reads.get(root) ?? new Map() });
        }
        this.#set(next, failed);
      }
    } catch (e) {
      if (generation !== this.#generation) return;
      this.roots = new Map();
      this.problem = { kind: "failed", message: messageOf(e) };
      this.#set(new Map(), new Map());
    } finally {
      if (generation === this.#generation) this.#running = false;
    }
  }

  /** The ledger a file belongs to: the one it is the root of, else the first that reads it. */
  rootOf(path: string | undefined): string | undefined {
    if (path === undefined) return undefined;
    if (this.roots.has(path)) return path;
    return [...this.roots.values()].find((r) => r.files.has(path))?.root;
  }

  /**
   * The diagnostics in one file, from every loaded ledger that read its current text, each once;
   * for a file no such ledger reads, those found parsing it. A ledger shown while it loads again
   * read an older text, whose places would be off in the current one.
   */
  diagnosticsIn(path: string): Diagnostic[] {
    const seen = new Set<string>();
    const out: Diagnostic[] = [];
    const text = this.textOf(path);
    let read = false;
    for (const entry of this.ledgers.values()) {
      if (!entry.files.has(path) || entry.ledger.data.get(path)?.text !== text) continue;
      read = true;
      for (const d of entry.diagnostics) {
        if (d.source !== path) continue;
        const id = JSON.stringify([d.code, d.span, d.message]);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(d);
      }
    }
    if (!read) out.push(...(this.#parsed.get(path)?.module.diagnostics ?? []));
    return out;
  }

  /** The text a module was parsed from, to tell whether an editor still shows the same text. */
  textOf(path: string): string | undefined {
    return this.#parsed.get(path)?.text;
  }

  dispose(): void {
    window.clearTimeout(this.#timer);
    this.#generation++;
    this.#listeners.clear();
  }

  #remember(root: string, load: LedgerLoad): void {
    const loads = new Map(this.#loads);
    loads.set(root, load);
    this.#loads = loads;
  }

  #set(ledgers: ReadonlyMap<string, LedgerEntry>, failures: ReadonlyMap<string, string>): void {
    this.ledgers = ledgers;
    this.failures = failures;
    for (const listener of [...this.#listeners]) listener();
  }
}

/**
 * How a ledger was loaded: the result, or why it failed, the mode, and the text of every file
 * asked for.
 */
interface LedgerLoad {
  readonly entry?: LedgerEntry;
  readonly failure?: string;
  readonly strict: boolean;
  readonly reads: ReadonlyMap<string, string | undefined>;
}

/** Whether the day a ledger was loaded on is still the day, or makes no difference to it. */
function isCurrent(ledger: Hueke, now: Date): boolean {
  const posts = [...ledger.schedules, ...ledger.installments].some((r) => r.automatic);
  return !posts || ledger.today === dayIn(ledger.settings.timezone, now);
}

/** Whether a ledger asked for the same files and read the same text in each. */
function sameReads(
  a: ReadonlyMap<string, string | undefined>,
  b: ReadonlyMap<string, string | undefined>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [path, text] of a) if (!b.has(path) || b.get(path) !== text) return false;
  return true;
}

/** Whether two sets of ledgers hold the same entries. */
function sameEntries(
  a: ReadonlyMap<string, LedgerEntry>,
  b: ReadonlyMap<string, LedgerEntry>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [root, entry] of a) if (b.get(root) !== entry) return false;
  return true;
}

/** Whether two sets of failures name the same roots with the same reasons. */
function sameFailures(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [root, why] of a) if (b.get(root) !== why) return false;
  return true;
}

/**
 * Resolves after the next frame is drawn, so what the views just set is on screen; a window not
 * drawn, such as one in the background, waits a short while instead.
 */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      window.clearTimeout(fallback);
      resolve();
    };
    const fallback = window.setTimeout(done, 50);
    if (typeof window.requestAnimationFrame === "function")
      window.requestAnimationFrame(() => window.setTimeout(done, 0));
  });
}

/** Whether two findings of roots have the same roots, files and counts. */
function sameRoots(
  a: ReadonlyMap<string, LedgerRoot>,
  b: ReadonlyMap<string, LedgerRoot>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [root, x] of a) {
    const y = b.get(root);
    if (
      !y ||
      x.transactions !== y.transactions ||
      x.files.size !== y.files.size ||
      [...x.files].some((f) => !y.files.has(f))
    )
      return false;
  }
  return true;
}
