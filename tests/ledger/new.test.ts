import { describe, expect, it } from "vitest";
import {
  isHiddenPath,
  ledgerPath,
  newLedgerText,
  ROOT_LANGUAGES,
  rootProblems,
  withRootsIn,
  scopeWith,
  usualPath,
} from "../../srcs/ledger/new";
import { LOCALES } from "../../srcs/i18n";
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
    expect(text).toBe(
      [
        "option timezone Asia/Taipei\n",
        ...["Assets", "Liabilities", "Equity", "Income", "Expenses"].map((x) => `account ${x}\n`),
      ].join("\n"),
    );
    const store = new LedgerStore(memory({ "main.hueke": text }), () => DEFAULT_LEDGER_SETTINGS);
    store.want("main.hueke");
    await store.reload();
    expect(store.ledgers.get("main.hueke")?.diagnostics).toEqual([]);
  });

  it("declares the roots named otherwise than the built-in ones, then an account at each", async () => {
    const roots = { asset: " 資產 ", liability: "", income: "Income", expense: "費用" };
    const text = newLedgerText("main.hueke", "Asia/Taipei", roots);
    expect(text).toBe(
      [
        "option timezone Asia/Taipei\n",
        "account-root 資產 asset\n",
        "account-root 費用 expense\n",
        ...["資產", "Liabilities", "Equity", "Income", "費用"].map((x) => `account ${x}\n`),
      ].join("\n"),
    );
    const store = new LedgerStore(memory({ "main.hueke": text }), () => DEFAULT_LEDGER_SETTINGS);
    store.want("main.hueke");
    await store.reload();
    expect(store.ledgers.get("main.hueke")?.diagnostics).toEqual([]);
  });
});

describe("rootProblems", () => {
  it("has none for empty names, the built-in ones, and others Core reads", () => {
    expect(rootProblems({}).size).toBe(0);
    expect(rootProblems({ asset: "  ", equity: "Equity", expense: "費用" }).size).toBe(0);
  });

  it("finds a name that cannot start an account name", () => {
    for (const name of ["A:B", "A B", "A,B", "1st", "a;b", "option"])
      expect([name, ...rootProblems({ asset: name })]).toEqual([name, ["asset", "unreadable"]]);
  });

  it("finds a name two types have, also a built-in one that is kept", () => {
    expect([...rootProblems({ asset: "Money", expense: "Money" })]).toEqual([
      ["asset", "taken"],
      ["expense", "taken"],
    ]);
    expect([...rootProblems({ asset: "Income" })]).toEqual([["asset", "taken"]]);
    expect(rootProblems({ asset: "Income", income: "Earnings" }).size).toBe(0);
  });
});

describe("ROOT_LANGUAGES", () => {
  it("has every interface language", () => {
    expect(ROOT_LANGUAGES.map((l) => l.code)).toEqual(expect.arrayContaining([...LOCALES]));
  });

  it("names the roots as Core can read", () => {
    for (const language of ROOT_LANGUAGES)
      expect([language.code, ...rootProblems(withRootsIn({}, language))]).toEqual([language.code]);
  });

  it("changes the names of another language, and keeps the user's own", () => {
    const [english, spanish, chinese] = ROOT_LANGUAGES;
    if (!english || !spanish || !chinese) throw new Error("missing a language");
    const mixed = withRootsIn({ ...chinese.names, asset: "錢" }, spanish);
    expect(mixed).toEqual({ ...spanish.names, asset: "錢" });
    expect(withRootsIn(mixed, english)).toEqual({ asset: "錢" });
    expect(withRootsIn({ asset: "Assets", income: " " }, chinese)).toEqual(chinese.names);
  });
});
