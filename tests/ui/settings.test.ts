import { describe, expect, it } from "vitest";
import { chooseLanguage, setPlatformLanguage } from "../../srcs/i18n";
import {
  DEFAULT_LEDGER_SETTINGS,
  deviceSettingsFrom,
  hiddenWith,
  ledgerSettingsFrom,
  recentWith,
  renamedPaths,
  savedApart,
  SHARED_SETTINGS,
} from "../../srcs/ui/settings";

const fields = SHARED_SETTINGS.flatMap((g) => g.fields);
const field = (name: string) => {
  const f = fields.find((x) => x.name === name);
  if (!f) throw new Error(`no setting ${name}`);
  return f;
};

describe("SHARED_SETTINGS", () => {
  it("reads each setting and changes only it", () => {
    for (const f of fields) {
      if (f.kind === "toggle") {
        const change = f.set(!f.get(DEFAULT_LEDGER_SETTINGS));
        expect(Object.keys(change)).toHaveLength(1);
        expect(f.get({ ...DEFAULT_LEDGER_SETTINGS, ...change })).toBe(
          !f.get(DEFAULT_LEDGER_SETTINGS),
        );
      } else if (f.kind === "text") {
        const change = f.set(" NTD ");
        expect(Object.keys(change)).toHaveLength(1);
        expect(f.get({ ...DEFAULT_LEDGER_SETTINGS, ...change })).toBe("NTD");
      } else {
        const values = f.options().map(([v]) => v);
        expect(values).toContain(f.get(DEFAULT_LEDGER_SETTINGS));
        for (const v of values) expect(f.get({ ...DEFAULT_LEDGER_SETTINGS, ...f.set(v) })).toBe(v);
      }
    }
  });

  it("falls back to the default for a choice it does not know", () => {
    const negative = field("settings.negative");
    if (negative.kind !== "choice") throw new Error("not a choice");
    expect(negative.set("brackets")).toEqual({ negative: "minus" });
  });

  it("reloads the ledgers only for the strict mode", () => {
    expect(fields.filter((f) => f.reload).map((f) => f.name)).toEqual(["settings.strict"]);
  });

  it("names its choices in the current language", () => {
    const negative = field("settings.negative");
    if (negative.kind !== "choice") throw new Error("not a choice");
    const parentheses = (): string | undefined =>
      negative.options().find(([v]) => v === "parentheses")?.[1];
    chooseLanguage("es");
    expect(parentheses()).toBe("Paréntesis: (1,234)");
    chooseLanguage("en");
    expect(parentheses()).toBe("Parentheses: (1,234)");
  });
});

describe("hiddenWith", () => {
  it("hides a ledger once, and shows it again", () => {
    const hide = (hiddenLedgers: readonly string[], root: string, hidden: boolean) =>
      hiddenWith({ ...DEFAULT_LEDGER_SETTINGS, hiddenLedgers }, root, hidden);
    expect(hide(["a.hueke"], "b.hueke", true)).toEqual(["a.hueke", "b.hueke"]);
    expect(hide(["a.hueke"], "a.hueke", true)).toEqual(["a.hueke"]);
    expect(hide(["a.hueke", "b.hueke"], "a.hueke", false)).toEqual(["b.hueke"]);
  });

  it("reads the hidden ledgers back, without what is not a path", () => {
    expect(ledgerSettingsFrom({ hiddenLedgers: ["a.hueke", 1] }).hiddenLedgers).toEqual([
      "a.hueke",
    ]);
    expect(ledgerSettingsFrom({ hiddenLedgers: "a.hueke" }).hiddenLedgers).toEqual([]);
  });
});

describe("recentWith", () => {
  it("puts the ledger shown first, once, and forgets the oldest", () => {
    const recent = (recentLedgers: readonly string[], root: string) =>
      recentWith({ ...DEFAULT_LEDGER_SETTINGS, recentLedgers }, root);
    expect(recent(["a.hueke", "b.hueke"], "b.hueke")).toEqual(["b.hueke", "a.hueke"]);
    const many = Array.from({ length: 20 }, (_, i) => `${String(i)}.hueke`);
    expect(recent(many, "new.hueke")).toEqual(["new.hueke", ...many.slice(0, 19)]);
  });
});

describe("the settings a device keeps for itself", () => {
  it("are saved apart from the others: the ledgers shown on it", () => {
    const settings = {
      ...DEFAULT_LEDGER_SETTINGS,
      hiddenLedgers: ["b.hueke"],
      recentLedgers: ["a.hueke"],
      lastLedger: "a.hueke",
    };
    const { device, shared } = savedApart(settings);
    expect(device).toEqual({ recentLedgers: ["a.hueke"], lastLedger: "a.hueke" });
    expect(shared).toMatchObject({ hiddenLedgers: ["b.hueke"], strict: false });
    expect(shared).not.toHaveProperty("recentLedgers");
    expect(shared).not.toHaveProperty("lastLedger");
    expect({ ...ledgerSettingsFrom(shared), ...deviceSettingsFrom(device) }).toEqual(settings);
  });

  it("are told apart in a change too, which has only what changes", () => {
    expect(savedApart({ lastLedger: "" })).toEqual({ device: { lastLedger: "" }, shared: {} });
    expect(savedApart({ strict: true })).toEqual({ device: {}, shared: { strict: true } });
  });

  it("take their defaults for anything missing or unknown", () => {
    expect(deviceSettingsFrom(null)).toEqual({ recentLedgers: [], lastLedger: "" });
    expect(deviceSettingsFrom({ recentLedgers: ["a.hueke", 1], lastLedger: 2 })).toEqual({
      recentLedgers: ["a.hueke"],
      lastLedger: "",
    });
  });
});

describe("the interface language", () => {
  it("offers the platform's language first, then each language named in itself", () => {
    const language = field("settings.language");
    if (language.kind !== "choice") throw new Error("not a choice");
    setPlatformLanguage("es");
    expect(language.options()).toEqual([
      ["auto", "Same as Obsidian (Español)"],
      ["en", "English"],
      ["es", "Español"],
      ["nan", "台文"],
      ["nan-Latn", "Tâi-gí"],
      ["hak", "客文（四縣）"],
    ]);
    setPlatformLanguage("en");
    expect(language.set("zh-TW")).toEqual({ language: "auto" });
    expect(ledgerSettingsFrom({ language: "nan" }).language).toBe("nan");
    expect(ledgerSettingsFrom({ language: "nan-Latn" }).language).toBe("nan-Latn");
    expect(ledgerSettingsFrom({ language: "zh-TW" }).language).toBe("auto");
  });
});

describe("ledgerSettingsFrom", () => {
  it("takes the default for anything missing or unknown", () => {
    expect(ledgerSettingsFrom(undefined)).toEqual(DEFAULT_LEDGER_SETTINGS);
    expect(ledgerSettingsFrom({ negative: "parentheses", weekStart: "monday", scope: 3 })).toEqual({
      ...DEFAULT_LEDGER_SETTINGS,
      negative: "parentheses",
    });
  });
});

describe("renamedPaths", () => {
  const settings = {
    ...DEFAULT_LEDGER_SETTINGS,
    scope: "Books\n /Finance/main.hueke \n\nFinance/main.hueke.bak",
    priceFile: "Finance/prices.hueke",
    transactionFile: "Finance/main.hueke",
    hiddenLedgers: ["Finance/main.hueke", "b.hueke"],
    recentLedgers: ["b.hueke", "Finance/main.hueke"],
    lastLedger: "Finance/main.hueke",
  };

  it("names a renamed file by its new path wherever it was named", () => {
    expect(renamedPaths(settings, "Finance/main.hueke", "Home/all.hueke")).toEqual({
      scope: "Books\nHome/all.hueke\n\nFinance/main.hueke.bak",
      priceFile: "Finance/prices.hueke",
      transactionFile: "Home/all.hueke",
      hiddenLedgers: ["Home/all.hueke", "b.hueke"],
      recentLedgers: ["b.hueke", "Home/all.hueke"],
      lastLedger: "Home/all.hueke",
    });
    expect(renamedPaths(settings, "Finance/prices.hueke", "p.hueke")?.priceFile).toBe("p.hueke");
  });

  it("follows a folder of the scope", () => {
    expect(renamedPaths(settings, "Books", "Old/Books")?.scope).toBe(
      "Old/Books\n /Finance/main.hueke \n\nFinance/main.hueke.bak",
    );
  });

  it("changes nothing for a path no setting names", () => {
    expect(renamedPaths(settings, "Finance/other.hueke", "x.hueke")).toBeUndefined();
    expect(renamedPaths(DEFAULT_LEDGER_SETTINGS, "Finance", "Money")).toBeUndefined();
  });
});
