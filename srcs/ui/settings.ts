// The settings every platform has: where ledgers are looked for, how they load, how amounts are
// shown, and the saved reports. A platform adds its own, such as the editor mode in Obsidian.
//
// The settings a user changes by hand are listed once, in `SHARED_SETTINGS`, with how each is
// read and changed; every platform's settings page draws them from it.

import {
  LOCALE_NAMES,
  LOCALES,
  platformLocale,
  t,
  type LanguageChoice,
  type MessageKey,
} from "../i18n";
import { compareText, compareValues, type PriceEntry } from "@hueke/hueke";
import { DEFAULT_DISPLAY, type BigNumbers, type NegativeStyle } from "../ledger/display";
import { reportsFrom, type ReportDefinition } from "../ledger/reports";
import { renamedScope } from "../ledger/roots";
import { savedObject, savedText } from "../ledger/saved";
import type { LoadSettings } from "../ledger/store";

export interface LedgerSettings extends LoadSettings {
  /** The interface language; "auto" follows the platform's. */
  readonly language: LanguageChoice;
  /** Show income positive and expense negative, from the owner's side. */
  readonly flipIncomeExpense: boolean;
  readonly negative: NegativeStyle;
  /** Write every amount as asterisks; toggled from the ledger page's menu. */
  readonly hideAmounts: boolean;
  /** Write rounded amounts exactly, as fractions. */
  readonly fractions: boolean;
  /** How large figures are written in short, such as on the overview's cards. */
  readonly bigNumbers: BigNumbers;
  /** Heatmap colors every kind of color vision tells apart: blue and orange for green and red. */
  readonly colorBlind: boolean;
  readonly reports: readonly ReportDefinition[];
  /** The commodity values are reported in; empty: the ledger's most used. */
  readonly reportCommodity: string;
  /** The file a price entered by hand is written to; empty: the root. */
  readonly priceFile: string;
  /** The file new transactions and Balances are written to; empty: the root. */
  readonly transactionFile: string;
  /** Prices used when a ledger has nothing to convert by, edited in the commodity dialog. */
  readonly fallbackPrices: readonly PriceEntry[];
  /** A ledger file's reading view shows every directive's text, not only one line for each. */
  readonly readerText: boolean;
  /** The roots of the ledgers left out where one is chosen; they load and open as any other. */
  readonly hiddenLedgers: readonly string[];
  /** The roots of the ledgers shown, the last one first; kept on the device (`DeviceSettings`). */
  readonly recentLedgers: readonly string[];
  /**
   * The root of the ledger opened last, which a new page opens on; empty until one is; kept on the
   * device (`DeviceSettings`).
   */
  readonly lastLedger: string;
}

/**
 * The settings each device keeps for itself: what was shown on it. The others go with the
 * ledgers, also to the user's other devices.
 */
export type DeviceSettings = Pick<LedgerSettings, "recentLedgers" | "lastLedger">;

export const DEFAULT_LEDGER_SETTINGS: LedgerSettings = {
  scope: "",
  strict: false,
  language: "auto",
  ...DEFAULT_DISPLAY,
  colorBlind: false,
  reports: [],
  reportCommodity: "",
  priceFile: "",
  transactionFile: "",
  fallbackPrices: [],
  readerText: false,
  hiddenLedgers: [],
  recentLedgers: [],
  lastLedger: "",
};

/**
 * A saved fallback table, without rows that are not a positive price of two commodities, and with
 * one row per pair, the first, either way round: Core refuses a table with two for one pair
 * (hueke docs/core/valuation.md, "Price tables").
 */
function fallbackFrom(data: unknown): PriceEntry[] {
  if (!Array.isArray(data)) return [];
  const pairs = new Set<string>();
  return data.flatMap((item: unknown) => {
    const d = savedObject(item);
    const commodity = savedText(d, "commodity", "");
    const quote = savedText(d, "quote", "");
    const unitPrice = savedText(d, "unitPrice", "");
    if (commodity === "" || quote === "" || commodity === quote || !isPositive(unitPrice))
      return [];
    const pair = JSON.stringify([commodity, quote].sort(compareText));
    if (pairs.has(pair)) return [];
    pairs.add(pair);
    return [{ commodity, quote, unitPrice }];
  });
}

/** Whether text is a positive value, as Core's value arithmetic reads one. */
export function isPositive(value: string): boolean {
  try {
    return compareValues(value, "0") > 0;
  } catch {
    return false;
  }
}

const negativeFrom = (value: unknown): NegativeStyle =>
  value === "parentheses" ? "parentheses" : "minus";

const languageFrom = (value: unknown): LanguageChoice => LOCALES.find((l) => l === value) ?? "auto";

const BIG_NUMBERS: readonly BigNumbers[] = ["auto", "full", "western", "eastern"];

const bigNumbersFrom = (value: unknown): BigNumbers =>
  BIG_NUMBERS.find((b) => b === value) ?? "auto";

const pathsFrom = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((x: unknown): x is string => typeof x === "string") : [];

/** Settings read back from saved data; anything missing or unknown takes its default. */
export function ledgerSettingsFrom(data: unknown): LedgerSettings {
  const d = savedObject(data);
  return {
    scope: savedText(d, "scope", ""),
    strict: d.strict === true,
    language: languageFrom(d.language),
    flipIncomeExpense: d.flipIncomeExpense !== false,
    negative: negativeFrom(d.negative),
    hideAmounts: d.hideAmounts === true,
    fractions: d.fractions === true,
    bigNumbers: bigNumbersFrom(d.bigNumbers),
    colorBlind: d.colorBlind === true,
    reports: reportsFrom(d.reports),
    reportCommodity: savedText(d, "reportCommodity", ""),
    priceFile: savedText(d, "priceFile", ""),
    transactionFile: savedText(d, "transactionFile", ""),
    fallbackPrices: fallbackFrom(d.fallbackPrices),
    readerText: d.readerText === true,
    hiddenLedgers: pathsFrom(d.hiddenLedgers),
    recentLedgers: pathsFrom(d.recentLedgers),
    lastLedger: savedText(d, "lastLedger", ""),
  };
}

/** The settings a device keeps for itself, read back from what it saved. */
export function deviceSettingsFrom(data: unknown): DeviceSettings {
  const d = savedObject(data);
  return { recentLedgers: pathsFrom(d.recentLedgers), lastLedger: savedText(d, "lastLedger", "") };
}

/** Settings, or a change of them, as the two that are saved apart: the device's, and the rest. */
export function savedApart<S extends Partial<LedgerSettings>>(
  settings: S,
): { readonly device: Partial<DeviceSettings>; readonly shared: Omit<S, keyof DeviceSettings> } {
  const { recentLedgers, lastLedger, ...shared } = settings;
  return {
    device: {
      ...(recentLedgers !== undefined && { recentLedgers }),
      ...(lastLedger !== undefined && { lastLedger }),
    },
    shared,
  };
}

/** The hidden ledgers with one hidden, or shown again. */
export function hiddenWith(
  settings: LedgerSettings,
  root: string,
  hidden: boolean,
): readonly string[] {
  const others = settings.hiddenLedgers.filter((x) => x !== root);
  return hidden ? [...others, root] : others;
}

/** How many ledgers shown last are remembered: more than are listed, as some may be hidden. */
const RECENT_KEPT = 20;

/** The ledgers shown last, with one shown now. */
export function recentWith(settings: LedgerSettings, root: string): readonly string[] {
  return [root, ...settings.recentLedgers.filter((x) => x !== root)].slice(0, RECENT_KEPT);
}

/**
 * What changes in the settings when a file or folder of the vault is renamed or moved: each path
 * that named it names it where it is now. Undefined when none did.
 */
export function renamedPaths(
  settings: LedgerSettings,
  old: string,
  path: string,
): Partial<LedgerSettings> | undefined {
  const renamed = (x: string): string => (x.trim() === old ? path : x);
  const change = {
    scope: renamedScope(settings.scope, old, path),
    priceFile: renamed(settings.priceFile),
    transactionFile: renamed(settings.transactionFile),
    hiddenLedgers: settings.hiddenLedgers.map(renamed),
    recentLedgers: settings.recentLedgers.map(renamed),
    lastLedger: renamed(settings.lastLedger),
  };
  const same = Object.entries(change).every(
    ([key, value]) =>
      JSON.stringify(value) === JSON.stringify(settings[key as keyof typeof change]),
  );
  return same ? undefined : change;
}

interface FieldBase {
  readonly name: MessageKey;
  readonly desc: MessageKey;
  /**
   * Whether a change reloads the ledgers, as one that changes which ledgers there are or how they
   * load.
   */
  readonly reload: boolean;
}

/** A setting shown as a switch. */
interface ToggleSetting extends FieldBase {
  readonly kind: "toggle";
  get(settings: LedgerSettings): boolean;
  set(value: boolean): Partial<LedgerSettings>;
}

/** A setting chosen from a list. */
interface ChoiceSetting extends FieldBase {
  readonly kind: "choice";
  /** The choices as [value, text], in the current language. */
  options(): readonly (readonly [string, string])[];
  get(settings: LedgerSettings): string;
  set(value: string): Partial<LedgerSettings>;
}

/** A setting written as one line of text, committed with Enter or on leaving it. */
interface TextSetting extends FieldBase {
  readonly kind: "text";
  readonly placeholder: string;
  get(settings: LedgerSettings): string;
  set(value: string): Partial<LedgerSettings>;
}

export type SettingField = ToggleSetting | ChoiceSetting | TextSetting;

interface SettingGroup {
  readonly title: MessageKey;
  readonly fields: readonly SettingField[];
}

/** The settings every platform's settings page offers. */
export const SHARED_SETTINGS: readonly SettingGroup[] = [
  {
    title: "settings.display",
    fields: [
      {
        kind: "choice",
        name: "settings.language",
        desc: "settings.language.desc",
        reload: false,
        // Each language is named in itself, so it can be found from any language.
        options: () => [
          ["auto", t("settings.language.auto", { language: LOCALE_NAMES[platformLocale()] })],
          ...LOCALES.map((l) => [l, LOCALE_NAMES[l]] as const),
        ],
        get: (s) => s.language,
        set: (v) => ({ language: languageFrom(v) }),
      },
      {
        kind: "choice",
        name: "settings.fractions",
        desc: "settings.fractions.desc",
        reload: false,
        options: () => [
          ["decimals", `${t("number.decimals")}: 333.33`],
          ["fractions", `${t("number.fractions")}: 333 1/3`],
        ],
        get: (s) => (s.fractions ? "fractions" : "decimals"),
        set: (v) => ({ fractions: v === "fractions" }),
      },
      {
        kind: "choice",
        name: "settings.bigNumbers",
        desc: "settings.bigNumbers.desc",
        reload: false,
        options: () => [
          ["auto", t("settings.bigNumbers.auto")],
          ["full", `${t("settings.bigNumbers.full")}: 12,345,678`],
          ["western", "12.35M (K, M, B, T)"],
          ["eastern", "1,234.6萬 (萬, 億, 兆)"],
        ],
        get: (s) => s.bigNumbers,
        set: (v) => ({ bigNumbers: bigNumbersFrom(v) }),
      },
      {
        kind: "toggle",
        name: "settings.flip",
        desc: "settings.flip.desc",
        reload: false,
        get: (s) => s.flipIncomeExpense,
        set: (flipIncomeExpense) => ({ flipIncomeExpense }),
      },
      {
        kind: "choice",
        name: "settings.negative",
        desc: "settings.negative.desc",
        reload: false,
        options: () => [
          ["minus", t("settings.negative.minus")],
          ["parentheses", t("settings.negative.parentheses")],
        ],
        get: (s) => s.negative,
        set: (v) => ({ negative: negativeFrom(v) }),
      },
      {
        kind: "toggle",
        name: "settings.colorBlind",
        desc: "settings.colorBlind.desc",
        reload: false,
        get: (s) => s.colorBlind,
        set: (colorBlind) => ({ colorBlind }),
      },
      {
        kind: "toggle",
        name: "page.hideAmounts",
        desc: "settings.hideAmounts.desc",
        reload: false,
        get: (s) => s.hideAmounts,
        set: (hideAmounts) => ({ hideAmounts }),
      },
      {
        kind: "toggle",
        name: "settings.readerText",
        desc: "settings.readerText.desc",
        reload: false,
        get: (s) => s.readerText,
        set: (readerText) => ({ readerText }),
      },
    ],
  },
  {
    title: "settings.valuation",
    fields: [
      {
        kind: "text",
        name: "settings.reportCommodity",
        desc: "settings.reportCommodity.desc",
        reload: false,
        placeholder: "NTD",
        get: (s) => s.reportCommodity,
        set: (v) => ({ reportCommodity: v.trim() }),
      },
      {
        kind: "text",
        name: "settings.priceFile",
        desc: "settings.priceFile.desc",
        reload: false,
        placeholder: "Finance/ledger/prices.hueke",
        get: (s) => s.priceFile,
        set: (v) => ({ priceFile: v.trim() }),
      },
    ],
  },
  {
    title: "settings.writing",
    fields: [
      {
        kind: "text",
        name: "settings.transactionFile",
        desc: "settings.transactionFile.desc",
        reload: false,
        placeholder: "Finance/ledger/2026.hueke",
        get: (s) => s.transactionFile,
        set: (v) => ({ transactionFile: v.trim() }),
      },
    ],
  },
  {
    title: "settings.loading",
    fields: [
      {
        kind: "toggle",
        name: "settings.strict",
        desc: "settings.strict.desc",
        reload: true,
        get: (s) => s.strict,
        set: (strict) => ({ strict }),
      },
    ],
  },
];
