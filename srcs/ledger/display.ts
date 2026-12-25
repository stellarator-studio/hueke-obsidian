// How amounts are shown, by the user's display settings. Income and expense can be shown from the
// owner's side: in the ledger income is negative and expense positive; flipped, income is
// positive and expense negative. A negative figure is written with a minus sign or in
// parentheses. Every value is written rounded to two places past its commodity's precision, so
// a fraction or a long product reads at a glance, or, when asked, as a fraction: a mixed number
// when its denominator is small, else rounded all the same. Only the text changes; every amount stays the ledger's exact value, which a rounded
// amount offers on hover. With amounts hidden, every value is written as asterisks, and nothing
// tells its size or sign. An amount with its commodity follows the commodity's format.

import {
  compareValues,
  formatText,
  multiplyValues,
  negateValue,
  valueText,
  type Amount,
  type Hueke,
  type Id,
} from "@hueke/hueke";
import { mixedParts, precisionOf, reducedFraction, roundedValue } from "./format";
import { commodityIndex } from "./memo";
import { accountType } from "./tree";

export type NegativeStyle = "minus" | "parentheses";

/**
 * How a large figure is written in short: as it is, in thousands, millions, billions and trillions
 * (`1.23M`), or in 萬, 億 and 兆 (`123.5萬`); `auto` follows the interface language.
 */
export type BigNumbers = "auto" | "full" | "western" | "eastern";

interface DisplayOptions {
  readonly flipIncomeExpense: boolean;
  readonly negative: NegativeStyle;
  /** Write every amount as asterisks, such as when others can see the screen. */
  readonly hideAmounts: boolean;
  /**
   * Write a rounded amount as a fraction instead, a mixed number (`333 1/3`), when its
   * denominator in lowest terms is at most `MAX_DENOMINATOR`; else it stays rounded.
   */
  readonly fractions: boolean;
  /** How `compact` writes a large figure; `auto` is resolved before a presenter is made. */
  readonly bigNumbers: BigNumbers;
}

export const DEFAULT_DISPLAY: DisplayOptions = {
  flipIncomeExpense: true,
  negative: "minus",
  hideAmounts: false,
  fractions: false,
  bigNumbers: "auto",
};

/** The least value `compact` writes in short: a figure of seven digits or more. */
const COMPACT_LEAST = "1000000";

/** The units of each way of writing in short, largest first, as a power of ten and its sign. */
const UNITS: Readonly<Record<"western" | "eastern", readonly (readonly [number, string])[]>> = {
  western: [
    [12, "T"],
    [9, "B"],
    [6, "M"],
    [3, "K"],
  ],
  eastern: [
    [12, "兆"],
    [8, "億"],
    [4, "萬"],
  ],
};

const powerOfTen = (power: number): string => `1${"0".repeat(power)}`;

/** The places past a commodity's precision that an amount is written with, at most. */
const ROUGH_PLACES = 2;

/** The largest denominator a rounded amount is written with as a fraction. */
const MAX_DENOMINATOR = 100;

/** What a hidden value is written as, the same for every amount. */
export const HIDDEN = "****";

export interface Presenter {
  /** Whether amounts of the account are shown with their sign flipped. */
  flips(account: Id): boolean;
  /**
   * The amount as shown for an account: flipped when the account is income or expense. Exact,
   * for what is computed or drawn from it.
   */
  shown(a: Amount, account?: Id): Amount;
  /** The value as text, without its commodity, rounded to `ROUGH_PLACES` past its precision. */
  value(a: Amount, account?: Id): string;
  /**
   * The amount with its commodity, a figure of seven digits or more written in short, such as
   * `1.23M NTD` or `123.5萬 NTD`, by `bigNumbers`; otherwise as `amount` writes it.
   */
  compact(a: Amount, account?: Id): string;
  /**
   * The amount with its commodity exactly, not rounded, for a figure shown as written, such as a
   * unit price typed in; hidden as every amount is.
   */
  asWritten(a: Amount, account?: Id): string;
  /**
   * The value and its commodity as text, rounded as `value` rounds it, written through the
   * commodity's format when it has one, else as `value code`.
   */
  amount(a: Amount, account?: Id): string;
  /**
   * The amount rounded as it is written, not flipped: for what must agree with the text, such as
   * whether a figure written as `0.00` is zero.
   */
  rounded(a: Amount): Amount;
  /**
   * The exact amount as `amount` writes it, when rounding changed it: a fraction as Core writes
   * it, followed by its mixed number when above one (`1,000/3 NTD = 333 1/3 NTD`), a decimal
   * with all its places. Undefined when the shown amount is exact, already written exactly as a
   * fraction (`fractions`), or hidden.
   */
  exact(a: Amount, account?: Id): string | undefined;
  /**
   * The exact value as a fraction in parts, to be drawn without its commodity: what goes before
   * and after it (the minus sign or parentheses), the whole part grouped, and the fraction left,
   * if any, as numerator and denominator. `1000/3` is `333` and `1`, `3`; `-1/6` is `-`, `` and
   * `1`, `6`; `0.125` is ``, `1`, `8`. Undefined when the denominator in lowest terms is above
   * `MAX_DENOMINATOR`. With amounts hidden, `HIDDEN` alone.
   */
  fractionParts(a: Amount, account?: Id): ExactParts | undefined;
  /** Value text with its commodity: through the commodity's format, else as `value code`. */
  withCommodity(value: string, commodity: Id): string;
  /** Whether rounding changes the amount as shown; never, with amounts hidden. */
  isRounded(a: Amount): boolean;
  /** Whether the shown value, rounded, is below zero; never, with amounts hidden. */
  negative(a: Amount, account?: Id): boolean;
  /** Whether rounded amounts are written exactly, as `DisplayOptions.fractions` says. */
  readonly fractions: boolean;
  /** Whether amounts are hidden: an amount written outside the presenter is then `HIDDEN`. */
  readonly hidden: boolean;
}

interface ExactParts {
  readonly before: string;
  readonly whole: string;
  readonly fraction?: readonly [string, string];
  readonly after: string;
}

export function negate(a: Amount): Amount {
  return { ...a, value: negateValue(a.value) };
}

export function presenter(ledger: Hueke, options: DisplayOptions): Presenter {
  const flips = (account: Id | undefined): boolean => {
    if (!options.flipIncomeExpense || account === undefined) return false;
    const type = accountType(ledger, account);
    return type === "income" || type === "expense";
  };
  const text = valueText(ledger);
  const precision = precisionOf(ledger);
  const commodities = commodityIndex(ledger);
  /** The value rounded for display: `ROUGH_PLACES` past its commodity's precision. */
  const rounded = (a: Amount): Amount => ({
    ...a,
    value: roundedValue(a.value, precision(a.commodity) + ROUGH_PLACES),
  });
  const shown = (a: Amount, account?: Id): Amount => (flips(account) ? negate(a) : a);
  const below = (s: Amount): boolean => compareValues(s.value, "0") < 0;
  const negative = (a: Amount, account?: Id): boolean =>
    !options.hideAmounts && below(shown(rounded(a), account));
  /** Value text without its sign, signed as the options say. */
  const signed = (unsigned: string, minus: boolean): string => {
    if (!minus) return unsigned;
    return options.negative === "minus" ? `-${unsigned}` : `(${unsigned})`;
  };
  const value = (a: Amount, account?: Id): string => {
    if (options.hideAmounts) return HIDDEN;
    if (options.fractions && isRounded(a)) {
      const parts = fractionParts(a, account);
      if (parts !== undefined) return partsText(parts);
    }
    const s = shown(rounded(a), account);
    return below(s) ? signed(text(negate(s)), true) : text(s);
  };
  /** Value text with its commodity: through the commodity's format, else as `value code`. */
  const withCommodity = (v: string, id: Id): string => {
    const commodity = commodities.get(id);
    if (commodity?.format === undefined) return `${v} ${id}`;
    // Through a format, parentheses hold the whole text, as the minus sign leads it.
    if (!v.startsWith("(")) return formatText(commodity, v);
    return `(${formatText(commodity, v.slice(1, -1))})`;
  };
  /** Whole numbers and fractions grouped by the ledger's marks, never padded. */
  const plain = (v: string): string => text({ value: v, commodity: "" });
  const isRounded = (a: Amount): boolean =>
    !options.hideAmounts && compareValues(rounded(a).value, a.value) !== 0;
  const exact = (a: Amount, account?: Id): string | undefined => {
    if (options.hideAmounts) return undefined;
    const s = shown(a, account);
    if (compareValues(rounded(s).value, s.value) === 0) return undefined;
    if (options.fractions && fractionParts(a, account) !== undefined) return undefined;
    const minus = below(s);
    const abs = minus ? negate(s) : s;
    const written = withCommodity(signed(text(abs), minus), a.commodity);
    const mixed = mixedParts(abs.value);
    if (mixed === undefined) return written;
    const parts = signed(`${plain(mixed.whole)} ${plain(mixed.rest)}`, minus);
    return `${written} = ${withCommodity(parts, a.commodity)}`;
  };
  const fractionParts = (a: Amount, account?: Id): ExactParts | undefined => {
    if (options.hideAmounts) return { before: "", whole: HIDDEN, after: "" };
    const s = shown(a, account);
    const minus = below(s);
    const abs = minus ? negate(s) : s;
    const reduced = reducedFraction(abs.value, MAX_DENOMINATOR);
    if (reduced === undefined) return undefined;
    const before = !minus ? "" : options.negative === "minus" ? "-" : "(";
    const after = minus && options.negative === "parentheses" ? ")" : "";
    if (!reduced.includes("/")) return { before, whole: plain(reduced), after };
    const mixed = mixedParts(reduced);
    const proper = mixed?.rest ?? reduced;
    const [n = "", d = ""] = proper.split("/");
    return {
      before,
      whole: mixed === undefined ? "" : plain(mixed.whole),
      fraction: [plain(n), plain(d)],
      after,
    };
  };
  /** The value in short: three or four digits, then the unit; undefined when not that large. */
  const short = (a: Amount, account?: Id): string | undefined => {
    if (options.hideAmounts || options.bigNumbers === "full" || options.bigNumbers === "auto")
      return undefined;
    const s = shown(a, account);
    const minus = below(s);
    const abs = minus ? negateValue(s.value) : s.value;
    if (compareValues(abs, COMPACT_LEAST) < 0) return undefined;
    const units = UNITS[options.bigNumbers];
    const at = units.findIndex(([power]) => compareValues(abs, powerOfTen(power)) >= 0);
    const unit = units[at];
    if (!unit) return undefined;
    const [power, sign] = unit;
    const scaled = multiplyValues(abs, `0.${"0".repeat(power - 1)}1`);
    const places = compareValues(scaled, "100") >= 0 ? 1 : 2;
    const figure = roundedValue(scaled, places);
    // Rounded up to one of the next unit, it is written in that one: `1B`, not `1,000M`.
    const next = units[at - 1];
    if (next && compareValues(figure, powerOfTen(next[0] - power)) >= 0)
      return signed(`1${next[1]}`, minus);
    return signed(`${plain(figure)}${sign}`, minus);
  };
  return {
    flips,
    shown,
    rounded,
    value,
    asWritten: (a, account) => {
      if (options.hideAmounts) return withCommodity(HIDDEN, a.commodity);
      const s = shown(a, account);
      const minus = below(s);
      return withCommodity(signed(text(minus ? negate(s) : s), minus), a.commodity);
    },
    compact: (a, account) => {
      const v = short(a, account);
      return v === undefined
        ? withCommodity(value(a, account), a.commodity)
        : withCommodity(v, a.commodity);
    },
    amount: (a, account) => withCommodity(value(a, account), a.commodity),
    exact,
    fractionParts,
    withCommodity,
    isRounded,
    negative,
    hidden: options.hideAmounts,
    fractions: options.fractions,
  };
}

/** An exact value as text: `-333 1/3`, `(1/6)`, `10.123456`. */
function partsText(p: ExactParts): string {
  const fraction = p.fraction === undefined ? "" : `${p.fraction[0]}/${p.fraction[1]}`;
  return `${p.before}${[p.whole, fraction].filter((x) => x !== "").join(" ")}${p.after}`;
}

/** `{ exact }` when the amount is shown rounded, else nothing: to spread into what holds it. */
export function exactOf(show: Presenter, a: Amount, account?: Id): { readonly exact?: string } {
  const exact = show.exact(a, account);
  return exact === undefined ? {} : { exact };
}
