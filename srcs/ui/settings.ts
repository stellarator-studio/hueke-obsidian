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
import { DEFAULT_DISPLAY, type NegativeStyle } from "../ledger/display";
import { reportsFrom, type ReportDefinition } from "../ledger/reports";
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
  /** Heatmap colors every kind of color vision tells apart: blue and orange for green and red. */
  readonly colorBlind: boolean;
  readonly reports: readonly ReportDefinition[];
}

export const DEFAULT_LEDGER_SETTINGS: LedgerSettings = {
  scope: "",
  strict: false,
  language: "auto",
  ...DEFAULT_DISPLAY,
  colorBlind: false,
  reports: [],
};

const negativeFrom = (value: unknown): NegativeStyle =>
  value === "parentheses" ? "parentheses" : "minus";

const languageFrom = (value: unknown): LanguageChoice => LOCALES.find((l) => l === value) ?? "auto";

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
    colorBlind: d.colorBlind === true,
    reports: reportsFrom(d.reports),
  };
}

interface FieldBase {
  readonly name: MessageKey;
  readonly desc: MessageKey;
  /** Whether a change reloads the ledgers, as one that changes which ledgers there are or how they load. */
  readonly reload: boolean;
}

/** A setting shown as a switch. */
export interface ToggleSetting extends FieldBase {
  readonly kind: "toggle";
  get(settings: LedgerSettings): boolean;
  set(value: boolean): Partial<LedgerSettings>;
}

/** A setting chosen from a list. */
export interface ChoiceSetting extends FieldBase {
  readonly kind: "choice";
  /** The choices as [value, text], in the current language. */
  options(): readonly (readonly [string, string])[];
  get(settings: LedgerSettings): string;
  set(value: string): Partial<LedgerSettings>;
}

export type SettingField = ToggleSetting | ChoiceSetting;

export interface SettingGroup {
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
