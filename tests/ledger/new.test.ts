import { describe, expect, it } from "vitest";
import {
  isHiddenPath,
  ledgerPath,
  newLedgerText,
  scopeWith,
  usualPath,
} from "../../srcs/ledger/new";
import { LedgerStore } from "../../srcs/ledger/store";
import { DEFAULT_LEDGER_SETTINGS } from "../../srcs/ui/settings";
import { memory } from "../helpers";

describe("usualPath", () => {
  it("is in the first place the scope looks in", () => {
    expect(usualPath("")).toBe("main.hueke");
    expect(usualPath("Finance/ledger/\nTrips")).toBe("Finance/ledger/main.hueke");
    expect(usualPath("Trips/japan.hueke")).toBe("Trips/japan.hueke");
  });
});

describe("ledgerPath", () => {
  it("adds the extension, and a file name to a folder", () => {
    expect(ledgerPath(" /Finance/ book ")).toBe("Finance/book.hueke");
    expect(ledgerPath("Finance/book.hueke")).toBe("Finance/book.hueke");
    expect(ledgerPath("Finance/")).toBe("Finance/main.hueke");
  });

  it("reads separators and spaces as the platform does", () => {
    expect(ledgerPath("Finance\\book")).toBe("Finance/book.hueke");
    expect(ledgerPath("My\u00a0money/book")).toBe("My money/book.hueke");
    expect(isHiddenPath(ledgerPath("Finance\\..\\..\\book"))).toBe(true);
  });

  it("is empty when nothing is typed", () => {
    expect(ledgerPath("  ")).toBe("");
    expect(ledgerPath("/")).toBe("");
  });
});

describe("isHiddenPath", () => {
  it("finds a name starting with a period anywhere in the path", () => {
    expect(isHiddenPath("../book.hueke")).toBe(true);
    expect(isHiddenPath("Finance/.old/book.hueke")).toBe(true);
    expect(isHiddenPath("Finance/v1.2/book.hueke")).toBe(false);
  });
});

describe("scopeWith", () => {
  it("adds a path the scope does not look in, and keeps the scope otherwise", () => {
    expect(scopeWith("", "book.hueke")).toBe("");
    expect(scopeWith("Finance", "Finance/book.hueke")).toBe("Finance");
    expect(scopeWith("Finance\n", "Trips/japan.hueke")).toBe("Finance\nTrips/japan.hueke");
  });
});

describe("newLedgerText", () => {
  it("is a ledger that loads without diagnostics, in the zone given", async () => {
    const text = newLedgerText("main.hueke", "Asia/Taipei");
    expect(text).toBe("option timezone Asia/Taipei\n");
    const store = new LedgerStore(memory({ "main.hueke": text }), () => DEFAULT_LEDGER_SETTINGS);
    store.want("main.hueke");
    await store.reload();
    expect(store.ledgers.get("main.hueke")?.diagnostics).toEqual([]);
  });
});
