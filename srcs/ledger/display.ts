// How amounts are shown, by the user's display settings. Income and expense can be shown from the
// owner's side: in the ledger income is negative and expense positive; flipped, income is
// positive and expense negative. A negative figure is written with a minus sign or in
// parentheses. Every value is written rounded to two places past its commodity's precision, so
// a fraction or a long product reads at a glance. Only the text changes; every amount stays the
// ledger's exact value. With amounts hidden, every value is written as asterisks, and nothing
// tells its size or sign. An amount with its commodity follows the commodity's format.

import {
  compareValues,
  formatText,
  negateValue,
  valueText,
  type Amount,
  type Hueke,
  type Id,
} from "@hueke/hueke";
import { precisionOf, roundedValue } from "./format";
import { commodityIndex } from "./memo";
import { accountType } from "./tree";

export type NegativeStyle = "minus" | "parentheses";

interface DisplayOptions {
  readonly flipIncomeExpense: boolean;
  readonly negative: NegativeStyle;
  /** Write every amount as asterisks, such as when others can see the screen. */
  readonly hideAmounts: boolean;
}

export const DEFAULT_DISPLAY: DisplayOptions = {
  flipIncomeExpense: true,
  negative: "minus",
  hideAmounts: false,
};

/** The places past a commodity's precision that an amount is written with, at most. */
const ROUGH_PLACES = 2;

/** What a hidden value is written as, the same for every amount. */
export const HIDDEN = "****";

export interface Presenter {
  /**
   * The amount as shown for an account: flipped when the account is income or expense. Exact,
   * for what is computed or drawn from it.
   */
  shown(a: Amount, account?: Id): Amount;
  /** The value as text, without its commodity, rounded to `ROUGH_PLACES` past its precision. */
  value(a: Amount, account?: Id): string;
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
  /** Whether the shown value, rounded, is below zero; never, with amounts hidden. */
  negative(a: Amount, account?: Id): boolean;
  /** Whether amounts are hidden: an amount written outside the presenter is then `HIDDEN`. */
  readonly hidden: boolean;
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
  const value = (a: Amount, account?: Id): string => {
    if (options.hideAmounts) return HIDDEN;
    const s = shown(rounded(a), account);
    if (!below(s) || options.negative === "minus") return text(s);
    return `(${text(negate(s))})`;
  };
  return {
    shown,
    rounded,
    value,
    amount: (a, account) => {
      const commodity = commodities.get(a.commodity);
      const v = value(a, account);
      if (commodity?.format === undefined) return `${v} ${a.commodity}`;
      // Through a format, parentheses hold the whole text, as the minus sign leads it.
      if (!v.startsWith("(")) return formatText(commodity, v);
      return `(${formatText(commodity, v.slice(1, -1))})`;
    },
    negative,
    hidden: options.hideAmounts,
  };
}
