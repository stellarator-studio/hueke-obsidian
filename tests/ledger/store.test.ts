import { describe, expect, it, vi } from "vitest";
import { LedgerStore, type LedgerFiles, type LoadSettings } from "../../srcs/ledger/store";
import { DECLARATIONS, memory } from "../helpers";

/** While set, initializing the ledger of this root throws, as a ledger Core cannot load would. */
const failing = vi.hoisted(() => ({ root: undefined as string | undefined }));

vi.mock("../../srcs/ledger/load", async (actual) => {
  const load = await actual<typeof import("../../srcs/ledger/load")>();
  return {
    ...load,
    initLedger: (...args: Parameters<typeof load.initLedger>) => {
      if (args[0] === failing.root) throw new Error("cannot initialize");
      return load.initLedger(...args);
    },
  };
});

const settings = (change: Partial<LoadSettings> = {}): (() => LoadSettings) => {
  const s = { scope: "", strict: false, ...change };
  return () => s;
};

const TRIP = `include trip-days.hueke
`;
const DAYS = `2026-10-01 * "Lunch"
    Expenses:Food  120 NTD
    Assets:Cash
`;
const DINNER = `
2026-10-02 * "Dinner"
    Expenses:Food  200 NTD
    Assets:Cash
`;

/** Ledger files the test can change, counting how often the store lists them (once a reload). */
function changing(texts: Record<string, string>): LedgerFiles & { lists: () => number } {
  const files = memory(texts);
  let lists = 0;
  return {
    list: () => {
      lists++;
      return files.list();
    },
    read: (path) => files.read(path),
    lists: () => lists,
  };
}

/** A store over files that the test can change, with its strict mode, counting its changes. */
async function loaded(texts: Record<string, string>, wanted: readonly string[] = []) {
  const files = changing(texts);
  const mode = { scope: "", strict: false };
  const store = new LedgerStore(files, () => mode);
  let changes = 0;
  store.on(() => changes++);
  for (const root of wanted) store.want(root);
  await store.reload();
  return { store, files, mode, changes: () => changes };
}

describe("LedgerStore", () => {
  it("posts the periods of schedules by the day in the ledger's zone, and loads again on the next", async () => {
    const text = `${DECLARATIONS}
schedule %rent "Rent"
    from 2026-11-05
    every 1 month
    Expenses:Housing  15000 NTD
    Bank:Checking
`;
    // 23:59 on the 4th in Taipei.
    let now = new Date("2026-11-04T15:59:00Z");
    const store = new LedgerStore(memory({ "main.hueke": text }), settings(), () => now);
    let changes = 0;
    store.on(() => changes++);
    store.want("main.hueke");
    await store.reload();
    expect(store.ledgers.get("main.hueke")?.ledger.transactions).toEqual([]);
    const before = changes;
    store.checkDay();
    await store.reload();
    expect(changes).toBe(before);
    now = new Date("2026-11-04T16:00:00Z");
    store.checkDay();
    await vi.waitFor(() => {
      expect(store.ledgers.get("main.hueke")?.ledger.today).toBe("2026-11-05");
    });
    expect(store.ledgers.get("main.hueke")?.ledger.transactions.map((t) => t.id)).toEqual([
      "rent/2026-11",
    ]);
  });

  it("finds every file no other file includes as a ledger, with its files, without loading it", async () => {
    const files = memory({
      "main.hueke": DECLARATIONS,
      "trip.hueke": TRIP,
      "trip-days.hueke": DAYS,
      "notes.md": "not a ledger",
    });
    const store = new LedgerStore(files, settings());
    let changes = 0;
    store.on(() => changes++);
    await store.reload();
    expect([...store.roots.keys()].sort()).toEqual(["main.hueke", "trip.hueke"]);
    expect([...(store.roots.get("trip.hueke")?.files ?? [])]).toEqual([
      "trip.hueke",
      "trip-days.hueke",
    ]);
    expect(store.ledgers.size).toBe(0);
    expect(store.problem).toBeUndefined();
    expect(changes).toBe(1);
    expect(store.textOf("trip-days.hueke")).toBe(DAYS);
  });

  it("counts the transactions a ledger writes, not those Core generates", async () => {
    const { store } = await loaded(
      {
        "main.hueke": `${DECLARATIONS}${DAYS}
2026-10-25 balance Assets:Cash 1000 NTD pad -> Equity:Opening
`,
      },
      ["main.hueke"],
    );
    expect(store.roots.get("main.hueke")?.transactions).toBe(1);
    expect(store.ledgers.get("main.hueke")?.ledger.transactions).toHaveLength(2);
  });

  it("tells the ledger of a file from parsing, loaded or not", async () => {
    const { store } = await loaded({
      "main.hueke": DECLARATIONS,
      "trip.hueke": TRIP,
      "trip-days.hueke": DAYS,
    });
    expect(store.rootOf("trip-days.hueke")).toBe("trip.hueke");
    expect(store.rootOf("main.hueke")).toBe("main.hueke");
    expect(store.rootOf("other.hueke")).toBeUndefined();
  });

  it("keeps to the scope", async () => {
    const files = memory({ "a/main.hueke": DECLARATIONS, "b/main.hueke": DECLARATIONS });
    const store = new LedgerStore(files, settings({ scope: "a" }));
    await store.reload();
    expect([...store.roots.keys()]).toEqual(["a/main.hueke"]);
  });

  it("says so when there is no ledger", async () => {
    const store = new LedgerStore(memory({}), settings());
    await store.reload();
    expect(store.roots.size).toBe(0);
    expect(store.problem).toEqual({ kind: "none" });
  });

  it("says why when reading a file fails", async () => {
    const texts: Record<string, string> = {
      "main.hueke": DECLARATIONS,
      "trip.hueke": "include broken.hueke\n",
    };
    const files: LedgerFiles = {
      list: () => Object.keys(texts),
      read: (path) =>
        path === "broken.hueke"
          ? Promise.reject(new Error("cannot read"))
          : Promise.resolve(texts[path]),
    };
    const store = new LedgerStore(files, settings());
    await store.reload();
    expect(store.roots.size).toBe(0);
    expect(store.ledgers.size).toBe(0);
    expect(store.problem).toEqual({ kind: "failed", message: "cannot read" });
  });

  it("lists a file's diagnostics once, from every loaded ledger that reads it", async () => {
    const { store } = await loaded(
      {
        "one.hueke": `${DECLARATIONS}include shared.hueke\n`,
        "two.hueke": `${DECLARATIONS}include shared.hueke\n`,
        "shared.hueke": `2026-10-01 * "Unbalanced"\n    Expenses:Food  120 NTD\n    Assets:Cash  -100 NTD\n`,
      },
      ["one.hueke", "two.hueke"],
    );
    const codes = store.diagnosticsIn("shared.hueke").map((d) => d.code);
    expect(codes).toContain("txn.unbalanced");
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("lists a file's parse diagnostics when no loaded ledger reads it", async () => {
    const { store } = await loaded({
      "main.hueke": DECLARATIONS,
      "trip.hueke": `include trip-days.hueke\n\n2026-10-01 * "Unbalanced"\n    Expenses:Food  120 NTD\n    Assets:Cash  -100 NTD\n`,
      "trip-days.hueke": "2026-10-01 * Lunch\n",
    });
    expect(store.diagnosticsIn("trip-days.hueke").map((d) => d.code)).not.toEqual([]);
    expect(store.diagnosticsIn("trip-days.hueke").every((d) => d.code.startsWith("parse."))).toBe(
      true,
    );
    // Parsing alone does not find what only loading finds.
    expect(store.diagnosticsIn("trip.hueke")).toEqual([]);
  });

  it("stops telling a listener once it is removed", async () => {
    const store = new LedgerStore(memory({ "main.hueke": DECLARATIONS }), settings());
    let changes = 0;
    const off = store.on(() => changes++);
    off();
    await store.reload();
    expect(changes).toBe(0);
  });
});

describe("LedgerStore loads a ledger asked for", () => {
  it("loads none that is not asked for", async () => {
    const { store } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP });
    expect(store.ledgers.size).toBe(0);
    expect(store.loading("main.hueke")).toBe(false);
  });

  it("loads a ledger asked for after a reload, and tells the listeners", async () => {
    const { store, changes } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP });
    store.want("main.hueke");
    expect(store.loading("main.hueke")).toBe(true);
    await vi.waitFor(() => {
      expect(store.ledgers.has("main.hueke")).toBe(true);
    });
    expect(store.loading("main.hueke")).toBe(false);
    expect([...store.ledgers.keys()]).toEqual(["main.hueke"]);
    expect(changes()).toBe(2);
  });

  it("loads a ledger asked for while a reload runs in that same reload", async () => {
    const files = changing({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP });
    const store = new LedgerStore(files, settings());
    store.want("main.hueke");
    store.on(() => {
      // Asked for once the first ledger is loaded, before the reload ends.
      if (store.ledgers.has("main.hueke")) store.want("trip.hueke");
    });
    await store.reload();
    expect([...store.ledgers.keys()].sort()).toEqual(["main.hueke", "trip.hueke"]);
    expect(files.lists()).toBe(1);
  });

  it("loads two ledgers asked for, one at a time, telling the listeners after each", async () => {
    const { store, changes } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP }, [
      "main.hueke",
      "trip.hueke",
    ]);
    expect([...store.ledgers.keys()].sort()).toEqual(["main.hueke", "trip.hueke"]);
    // Once the roots are found, then once each ledger is loaded.
    expect(changes()).toBe(3);
  });

  it("keeps the ledger as it was shown until its changed file is loaded again", async () => {
    const texts = { "main.hueke": DECLARATIONS, "trip.hueke": TRIP, "trip-days.hueke": DAYS };
    const { store } = await loaded(texts, ["main.hueke", "trip.hueke"]);
    const main = store.ledgers.get("main.hueke");
    const trip = store.ledgers.get("trip.hueke");
    const shown: unknown[] = [];
    store.on(() => shown.push(store.ledgers.get("trip.hueke")));
    texts["trip-days.hueke"] = `${DAYS}${DINNER}`;
    await store.reload();
    // The roots changed, as the file writes one more transaction: the old ledger is still shown.
    expect(shown).toHaveLength(2);
    expect(shown[0]).toBe(trip);
    expect(shown[1]).not.toBe(trip);
    expect(store.ledgers.get("main.hueke")).toBe(main);
    expect(store.ledgers.get("trip.hueke")?.ledger.transactions).toHaveLength(2);
    expect(store.roots.get("trip.hueke")?.transactions).toBe(2);
  });

  it("ends a reload that a newer one took over from only with the newer one", async () => {
    const texts = { "main.hueke": `${DECLARATIONS}${DAYS}` };
    const { store } = await loaded(texts, ["main.hueke"]);
    texts["main.hueke"] += DINNER;
    const count = (): number | undefined =>
      store.ledgers.get("main.hueke")?.ledger.transactions.length;
    const counts: (number | undefined)[] = [];
    // The first waits for what it wrote; another change starts the others meanwhile.
    const first = store.reload().then(() => counts.push(count()));
    const others = [store.reload(), store.reload()];
    await first;
    expect(counts).toEqual([2]);
    await Promise.all(others);
    expect(count()).toBe(2);
  });

  it("puts a ledger that fails to load in the failures, and tries it again once its files change", async () => {
    failing.root = "trip.hueke";
    try {
      const texts = { "main.hueke": DECLARATIONS, "trip.hueke": TRIP, "trip-days.hueke": DAYS };
      const { store, changes } = await loaded(texts, ["main.hueke", "trip.hueke"]);
      expect([...store.ledgers.keys()]).toEqual(["main.hueke"]);
      expect([...store.failures]).toEqual([["trip.hueke", "cannot initialize"]]);
      expect(store.loading("trip.hueke")).toBe(false);
      expect(store.problem).toBeUndefined();
      failing.root = undefined;
      // None of its files changed: it is not tried again, and no listener is told.
      const before = changes();
      await store.reload();
      expect([...store.failures]).toEqual([["trip.hueke", "cannot initialize"]]);
      expect(changes()).toBe(before);
      texts["trip-days.hueke"] = `${DAYS}${DINNER}`;
      await store.reload();
      expect([...store.ledgers.keys()].sort()).toEqual(["main.hueke", "trip.hueke"]);
      expect(store.failures.size).toBe(0);
    } finally {
      failing.root = undefined;
    }
  });

  it("tries a ledger that failed again when asked to reload, though nothing changed", async () => {
    failing.root = "trip.hueke";
    try {
      const { store } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP }, [
        "trip.hueke",
      ]);
      expect(store.failures.has("trip.hueke")).toBe(true);
      failing.root = undefined;
      await store.reload(true);
      expect(store.ledgers.has("trip.hueke")).toBe(true);
      expect(store.failures.size).toBe(0);
    } finally {
      failing.root = undefined;
    }
  });

  it("does not call a root loading once it is gone", async () => {
    const texts: Record<string, string> = { "main.hueke": DECLARATIONS, "trip.hueke": TRIP };
    const { store } = await loaded(texts);
    store.want("trip.hueke");
    delete texts["trip.hueke"];
    await store.reload();
    expect(store.roots.has("trip.hueke")).toBe(false);
    expect(store.loading("trip.hueke")).toBe(false);
  });

  it("leaves out the diagnostics of a ledger that read an older text of the file", async () => {
    const unbalanced = `2026-10-01 * "Unbalanced"\n    Expenses:Food  120 NTD\n    Assets:Cash  -100 NTD\n`;
    const texts = {
      "main.hueke": DECLARATIONS,
      "trip.hueke": `include days.hueke\n`,
      "days.hueke": unbalanced,
    };
    const { store } = await loaded(texts, ["trip.hueke"]);
    expect(store.diagnosticsIn("days.hueke").map((d) => d.code)).toContain("txn.unbalanced");
    // A transaction added above moves every place; while the ledger loads again, the old one is
    // shown, but its diagnostics would point at the wrong places.
    texts["days.hueke"] = `${DAYS}\n${unbalanced}`;
    const seen: string[][] = [];
    store.on(() => seen.push(store.diagnosticsIn("days.hueke").map((d) => d.code)));
    await store.reload();
    expect(seen[0]).not.toContain("txn.unbalanced");
    expect(store.diagnosticsIn("days.hueke").map((d) => d.code)).toContain("txn.unbalanced");
  });
});

describe("LedgerStore reloads", () => {
  const entryOf = (store: LedgerStore, root: string) => store.ledgers.get(root);

  it("loads again only the ledger whose file changed", async () => {
    const texts = { "main.hueke": DECLARATIONS, "trip.hueke": TRIP, "trip-days.hueke": DAYS };
    const { store } = await loaded(texts, ["main.hueke", "trip.hueke"]);
    const main = entryOf(store, "main.hueke");
    const trip = entryOf(store, "trip.hueke");
    texts["trip-days.hueke"] = `${DAYS}${DINNER}`;
    await store.reload();
    expect(entryOf(store, "main.hueke")).toBe(main);
    expect(entryOf(store, "trip.hueke")).not.toBe(trip);
    expect(entryOf(store, "trip.hueke")?.ledger.transactions).toHaveLength(2);
  });

  it("tells no listener when nothing changed, and keeps every ledger", async () => {
    const { store, changes } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP }, [
      "main.hueke",
      "trip.hueke",
    ]);
    const before = changes();
    const main = entryOf(store, "main.hueke");
    const trip = entryOf(store, "trip.hueke");
    await store.reload();
    expect(changes()).toBe(before);
    expect(entryOf(store, "main.hueke")).toBe(main);
    expect(entryOf(store, "trip.hueke")).toBe(trip);
  });

  it("loads every ledger asked for again when asked to, though nothing changed", async () => {
    const { store, changes } = await loaded({ "main.hueke": DECLARATIONS, "trip.hueke": TRIP }, [
      "main.hueke",
      "trip.hueke",
    ]);
    const before = changes();
    const main = entryOf(store, "main.hueke");
    const trip = entryOf(store, "trip.hueke");
    await store.reload(true);
    expect(changes()).toBeGreaterThan(before);
    expect(entryOf(store, "main.hueke")).not.toBe(main);
    expect(entryOf(store, "trip.hueke")).not.toBe(trip);
  });

  it("loads every ledger asked for again when strict mode changes", async () => {
    const { store, mode, changes } = await loaded(
      { "main.hueke": DECLARATIONS, "trip.hueke": TRIP },
      ["main.hueke", "trip.hueke"],
    );
    const before = changes();
    const main = entryOf(store, "main.hueke");
    const trip = entryOf(store, "trip.hueke");
    mode.strict = true;
    await store.reload();
    expect(changes()).toBeGreaterThan(before);
    expect(entryOf(store, "main.hueke")).not.toBe(main);
    expect(entryOf(store, "trip.hueke")).not.toBe(trip);
  });

  it("loads a ledger again when a file it includes, missing before, appears", async () => {
    const texts: Record<string, string> = { "main.hueke": DECLARATIONS, "trip.hueke": TRIP };
    const { store } = await loaded(texts, ["main.hueke", "trip.hueke"]);
    const main = entryOf(store, "main.hueke");
    const trip = entryOf(store, "trip.hueke");
    expect(trip?.diagnostics.map((d) => d.code)).toContain("module.missing");
    texts["trip-days.hueke"] = DAYS;
    await store.reload();
    expect(entryOf(store, "main.hueke")).toBe(main);
    expect(entryOf(store, "trip.hueke")).not.toBe(trip);
    expect(entryOf(store, "trip.hueke")?.diagnostics.map((d) => d.code)).not.toContain(
      "module.missing",
    );
  });

  it("loads again every ledger that includes a changed file", async () => {
    const texts = {
      "one.hueke": `${DECLARATIONS}include shared.hueke\n`,
      "two.hueke": `${DECLARATIONS}include shared.hueke\n`,
      "shared.hueke": DAYS,
    };
    const { store } = await loaded(texts, ["one.hueke", "two.hueke"]);
    const one = entryOf(store, "one.hueke");
    const two = entryOf(store, "two.hueke");
    texts["shared.hueke"] = `${DAYS}; checked\n`;
    await store.reload();
    expect(entryOf(store, "one.hueke")).not.toBe(one);
    expect(entryOf(store, "two.hueke")).not.toBe(two);
  });
});
