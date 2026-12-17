// Presentation helpers shared by the views. They follow the CLI's output (hueke docs/cli.md,
// "Output") so a number reads the same in the terminal and in Obsidian. Nothing here changes what
// the API computed.

import type { Hueke, Id } from "@hueke/hueke";
import { accountIndex, commodityIndex, entityIndex } from "./memo";

/** Each commodity's precision, the places its amounts are padded to; 0 for one not listed. */
export function precisionOf(ledger: Hueke): (commodity: string) => number {
  const commodities = commodityIndex(ledger);
  return (commodity) => commodities.get(commodity)?.precision ?? 0;
}

/**
 * An exact value, a decimal or a fraction such as `"-1000/3"`, rounded to `places` decimal
 * places, halves away from zero, as a decimal without trailing zeros. For display only, as the
 * presenter writes every amount: the arithmetic is on whole numbers, never floating point.
 */
export function roundedValue(value: string, places: number): string {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const slash = unsigned.indexOf("/");
  let numerator: bigint;
  let denominator: bigint;
  if (slash >= 0) {
    numerator = BigInt(unsigned.slice(0, slash));
    denominator = BigInt(unsigned.slice(slash + 1));
  } else {
    const [whole = "0", fraction = ""] = unsigned.split(".");
    numerator = BigInt(`${whole}${fraction}` || "0");
    denominator = BigInt(10) ** BigInt(fraction.length);
  }
  const scaled = numerator * BigInt(10) ** BigInt(places);
  let units = scaled / denominator;
  if ((scaled % denominator) * BigInt(2) >= denominator) units += BigInt(1);
  if (units === BigInt(0)) return "0";
  const digits = units.toString().padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places);
  const fraction = digits.slice(digits.length - places).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/**
 * A fraction above one, such as `"-1000/3"`, as its whole part and the proper fraction left,
 * `{ whole: "-333", rest: "1/3" }`; undefined for a decimal or a fraction below one.
 */
export function mixedParts(value: string): { whole: string; rest: string } | undefined {
  const match = /^(-?)(\d+)\/(\d+)$/.exec(value);
  if (!match) return undefined;
  const [, sign = "", n = "0", d = "1"] = match;
  const numerator = BigInt(n);
  const denominator = BigInt(d);
  const whole = numerator / denominator;
  if (whole === BigInt(0)) return undefined;
  return {
    whole: `${sign}${whole.toString()}`,
    rest: `${(numerator % denominator).toString()}/${d}`,
  };
}

/**
 * An exact value, a decimal or a fraction, as a fraction in lowest terms: `"-12.5"` is
 * `"-25/2"`, `"2000/6"` is `"1000/3"`, a whole number such as `"12"` stays as it is. With
 * `maxDenominator`, undefined when the denominator is above it.
 */
export function reducedFraction(value: string, maxDenominator?: number): string | undefined {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const slash = unsigned.indexOf("/");
  let numerator: bigint;
  let denominator: bigint;
  if (slash >= 0) {
    numerator = BigInt(unsigned.slice(0, slash));
    denominator = BigInt(unsigned.slice(slash + 1));
  } else {
    const [whole = "0", fraction = ""] = unsigned.split(".");
    numerator = BigInt(`${whole}${fraction}` || "0");
    denominator = BigInt(10) ** BigInt(fraction.length);
  }
  let a = numerator;
  let b = denominator;
  while (b !== BigInt(0)) [a, b] = [b, a % b];
  if (a > BigInt(1)) {
    numerator /= a;
    denominator /= a;
  }
  if (maxDenominator !== undefined && denominator > BigInt(maxDenominator)) return undefined;
  const sign = negative && numerator !== BigInt(0) ? "-" : "";
  if (denominator === BigInt(1)) return `${sign}${numerator.toString()}`;
  return `${sign}${numerator.toString()}/${denominator.toString()}`;
}

/** The display name of an account or entity in place of its ID, when `names` is on. */
export function shownName(
  ledger: Hueke,
  names: boolean,
): { readonly account: (id: Id) => string; readonly entity: (id: Id) => string } {
  if (!names) return { account: (id) => id, entity: (id) => id };
  const accounts = accountIndex(ledger);
  const entities = entityIndex(ledger);
  return {
    account: (id) => accounts.get(id)?.displayName ?? id,
    entity: (id) => entities.get(id)?.displayName ?? id,
  };
}

/**
 * A commodity as a list names it: its code, followed by ` · ` and its display name when it has
 * one, as `TWSE:0050 · Yuanta Taiwan 50`.
 */
export function commodityTitle(ledger: Hueke, id: string): string {
  const name = commodityIndex(ledger).get(id)?.displayName;
  return name === undefined ? id : `${id} · ${name}`;
}
