import { describe, expect, it } from "vitest";
import { LedgerStore, type LedgerFiles, type LoadSettings } from "../../srcs/ledger/store";
import { DECLARATIONS, memory } from "../helpers";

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

describe("LedgerStore", () => {
  it("loads every file no other file includes as a ledger", async () => {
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
    expect([...store.ledgers.keys()].sort()).toEqual(["main.hueke", "trip.hueke"]);
    expect(store.problem).toBeUndefined();
    expect(changes).toBe(1);
    expect(store.rootOf("trip-days.hueke")).toBe("trip.hueke");
    expect(store.rootOf("main.hueke")).toBe("main.hueke");
    expect(store.textOf("trip-days.hueke")).toBe(DAYS);
  });

  it("keeps to the scope", async () => {
    const files = memory({ "a/main.hueke": DECLARATIONS, "b/main.hueke": DECLARATIONS });
    const store = new LedgerStore(files, settings({ scope: "a" }));
    await store.reload();
    expect([...store.ledgers.keys()]).toEqual(["a/main.hueke"]);
  });

  it("says so when there is no ledger", async () => {
    const store = new LedgerStore(memory({}), settings());
    await store.reload();
    expect(store.ledgers.size).toBe(0);
    expect(store.problem).toEqual({ kind: "none" });
  });

  it("lists a file's diagnostics once, from every ledger that reads it", async () => {
    const files = memory({
      "one.hueke": `${DECLARATIONS}include shared.hueke\n`,
      "two.hueke": `${DECLARATIONS}include shared.hueke\n`,
      "shared.hueke": `2026-10-01 * "Unbalanced"\n    Expenses:Food  120 NTD\n    Assets:Cash  -100 NTD\n`,
    });
    const store = new LedgerStore(files, settings());
    await store.reload();
    const codes = store.diagnosticsIn("shared.hueke").map((d) => d.code);
    expect(codes).toContain("txn.unbalanced");
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("keeps the other ledgers when one fails to load", async () => {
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
    expect([...store.ledgers.keys()]).toEqual(["main.hueke"]);
    expect([...store.failures]).toEqual([["trip.hueke", "cannot read"]]);
    expect(store.problem).toBeUndefined();
  });

  it("says why when every ledger fails to load", async () => {
    const files: LedgerFiles = {
      list: () => ["trip.hueke"],
      read: (path) =>
        path === "trip.hueke"
          ? Promise.resolve("include broken.hueke\n")
          : Promise.reject(new Error("cannot read")),
    };
    const store = new LedgerStore(files, settings());
    await store.reload();
    expect(store.ledgers.size).toBe(0);
    expect(store.problem).toEqual({ kind: "failed", message: "trip.hueke: cannot read" });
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
