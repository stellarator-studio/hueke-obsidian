// Presentation helpers shared by the views. They follow the CLI's output (hueke docs/cli.md,
// "Output") so a number reads the same in the terminal and in Obsidian. Nothing here changes what
// the API computed.

import { valueText, type Amount, type Hueke, type Id } from "@hueke/hueke";
import { accountIndex, commodityIndex, entityIndex } from "./memo";

/** Each commodity's precision, the places its amounts are padded to; 0 for one not listed. */
export function precisionOf(ledger: Hueke): (commodity: string) => number {
  const commodities = commodityIndex(ledger);
  return (commodity) => commodities.get(commodity)?.precision ?? 0;
}

/** The places past a commodity's precision that a unit price worked out is written with, at most. */
const UNIT_PRICE_PLACES = 4;

/** The most places a unit price is written with, however small. */
const UNIT_PRICE_MOST = 12;

/**
 * A unit price without its commodity, with more places than an amount: it is multiplied by a
 * quantity, so `0.21` for `0.2164` would not give the value beside it. One too small for those
 * places gets enough to show its first digits, rather than `0`.
 */
export function roundedUnitPrice(ledger: Hueke, a: Amount): string {
  let places = precisionOf(ledger)(a.commodity) + UNIT_PRICE_PLACES;
  if (roundedValue(a.value, places) === "0") {
    while (places < UNIT_PRICE_MOST && roundedValue(a.value, places) === "0") places++;
    places += 2;
  }
  return valueText(ledger)({ ...a, value: roundedValue(a.value, places) });
}

/** What a thrown value says, for a message. */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** An exact value, a decimal or a fraction, as whole numbers: its sign apart, not reduced. */
function ratioOf(value: string): { negative: boolean; numerator: bigint; denominator: bigint } {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [over = "", under] = unsigned.split("/");
  if (under !== undefined) return { negative, numerator: BigInt(over), denominator: BigInt(under) };
  const [whole = "0", fraction = ""] = unsigned.split(".");
  return {
    negative,
    numerator: BigInt(`${whole}${fraction}` || "0"),
    denominator: BigInt(10) ** BigInt(fraction.length),
  };
}

/**
 * An exact value, a decimal or a fraction such as `"-1000/3"`, rounded to `places` decimal
 * places, halves away from zero, as a decimal without trailing zeros. For display only, as the
 * presenter writes every amount: the arithmetic is on whole numbers, never floating point.
 */
export function roundedValue(value: string, places: number): string {
  const { negative, numerator, denominator } = ratioOf(value);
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
  const { negative, ...ratio } = ratioOf(value);
  let { numerator, denominator } = ratio;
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

/** How a list shows an account or a commodity, by its display name when it has one. */
export interface ListedName {
  /** Its display name, else the last segment of its ID. */
  readonly label: string;
  /** The last segment of its ID, where the label shows another name. */
  readonly written?: string;
  /** Its whole ID, followed by ` · ` and its display name when it has one. */
  readonly title: string;
}

export function listedName(id: Id, displayName: string | undefined): ListedName {
  const segment = id.slice(id.lastIndexOf(":") + 1);
  if (displayName === undefined) return { label: segment, title: id };
  return {
    label: displayName,
    ...(displayName !== segment && { written: segment }),
    title: `${id} · ${displayName}`,
  };
}

/**
 * A commodity as a list names it: its code, followed by ` · ` and its display name when it has
 * one, as `TWSE:0050 · Yuanta Taiwan 50`.
 */
export const commodityTitle = (ledger: Hueke, id: Id): string =>
  listedName(id, commodityIndex(ledger).get(id)?.displayName).title;
