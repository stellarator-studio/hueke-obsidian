// Interface text in one of the interface languages: English, Spanish, Formosan Taigi and Formosan
// Hakka (Sixian), Taigi in Han characters or in romanization and Hakka in Han characters. The
// settings choose one, or follow the platform's language; any language other than Spanish, Taigi
// and Hakka falls back to English. Ledger content and Core's diagnostic messages are shown as they
// are.

import { en, type Messages } from "./en";
import { es } from "./es";
import { hak } from "./hak";
import { nan } from "./nan";
import { inScript } from "./script";

/** An interface language, by its language code; Taigi with `Latn` is in romanization. */
export type Locale = "en" | "es" | "nan" | "nan-Latn" | "hak";
export type MessageKey = keyof Messages;

interface LocaleInfo {
  /** The language named in itself, as the choice of language shows it in every language. */
  readonly name: string;
  readonly messages: Messages;
  /**
   * The locale dates and numbers are formatted in. Few platforms have formats of their own for
   * Taigi and Hakka, so they take Taiwan's.
   */
  readonly format: string;
  /** A month's short name, where the format locale's would be in the wrong script. */
  readonly month?: (month: number) => string;
}

/** Each interface language, in the order the settings offer them. */
const INFO: Readonly<Record<Locale, LocaleInfo>> = {
  en: { name: "English", messages: en, format: "en" },
  es: { name: "Español", messages: es, format: "es" },
  nan: { name: "台文", messages: inScript(nan, "hani"), format: "zh-TW" },
  "nan-Latn": {
    name: "Tâi-gí",
    messages: inScript(nan, "latn"),
    format: "zh-TW",
    month: (m) => `${String(m)} gue̍h`,
  },
  hak: { name: "客文（四縣）", messages: hak, format: "zh-TW" },
};

/** The interface languages, in the order the settings offer them. */
export const LOCALES = Object.keys(INFO) as readonly Locale[];

/** Each language named in itself, as the choice of language shows it in every language. */
export const LOCALE_NAMES = Object.fromEntries(LOCALES.map((l) => [l, INFO[l].name])) as Readonly<
  Record<Locale, string>
>;

/** The interface language a user chooses: one of the locales, or "auto" for the platform's. */
export type LanguageChoice = "auto" | Locale;

let current: Locale = "en";
/** The platform's language, as one of the locales. */
let platform: Locale = "en";

/** Tells the platform's language code, which "auto" follows. */
export function setPlatformLanguage(language: string): void {
  platform = localeOf(language);
}

/** The locale "auto" stands for: the platform's language, or English. */
export function platformLocale(): Locale {
  return platform;
}

/** Uses the chosen interface language. */
export function chooseLanguage(choice: LanguageChoice): void {
  current = choice === "auto" ? platform : choice;
}

/**
 * The locale for a platform's language code, such as "es-MX", "nan-TW", "nan-Latn-TW" or
 * "zh-TW": Spanish, Taigi or Hakka by the code's language, Taigi romanized when the code says
 * Latn, English for every other language.
 */
export function localeOf(language: string): Locale {
  const [code = "", ...rest] = language.toLowerCase().split(/[-_]/);
  const latn = code === "nan" && rest.includes("latn");
  return LOCALES.find((l) => l === (latn ? "nan-Latn" : code)) ?? "en";
}

export function locale(): Locale {
  return current;
}

/** The locale to format dates and numbers in for the current interface language. */
export function formatLocale(): string {
  return INFO[current].format;
}

/** The text for a key, with `{name}` placeholders filled from `vars`. */
export function t(key: MessageKey, vars: Readonly<Record<string, string | number>> = {}): string {
  return INFO[current].messages[key].replace(/\{(\w+)\}/g, (all, name: string) =>
    name in vars ? String(vars[name]) : all,
  );
}

/** A month's short name in the current locale: "Nov", "nov", "11月", "11 gue̍h". `month` is 1 to 12. */
export function monthName(month: number): string {
  const own = INFO[current].month;
  if (own !== undefined) return own(month);
  return new Intl.DateTimeFormat(formatLocale(), { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, month - 1, 1)),
  );
}
