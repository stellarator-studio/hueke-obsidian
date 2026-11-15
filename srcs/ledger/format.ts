// Presentation helpers shared by the views. They follow the CLI's output (hueke docs/cli.md,
// "Output") so a number reads the same in the terminal and in Obsidian. Nothing here changes what
// the API computed.

import type { Amount, Commodity, Hueke, Id } from "@hueke/hueke";

/**
 * Writes a value without its commodity: in the ledger's marks, padded with zeros up to the
 * commodity's precision, never dropping digits. A fraction is grouped but not padded.
 */
export function valueText(ledger: Hueke): (a: Amount) => string {
  const precisions = new Map(ledger.commodities.map((c) => [c.id, c.precision]));
  const { decimalMark, groupMark } = ledger.settings;
  const number = (value: string, precision: number): string => {
    const negative = value.startsWith("-");
    const [whole = "", fraction = ""] = (negative ? value.slice(1) : value).split(".");
    const grouped = groupMark === null ? whole : whole.replace(/\B(?=(\d{3})+$)/g, groupMark);
    const digits = fraction.padEnd(precision, "0");
    return `${negative ? "-" : ""}${grouped}${digits ? `${decimalMark}${digits}` : ""}`;
  };
  return (a) => {
    const slash = a.value.indexOf("/");
    if (slash >= 0)
      return `${number(a.value.slice(0, slash), 0)}/${number(a.value.slice(slash + 1), 0)}`;
    return number(a.value, precisions.get(a.commodity) ?? 0);
  };
}

/** Each commodity's precision, the places its amounts are padded to; 0 for one not listed. */
export function precisionOf(ledger: Hueke): (commodity: string) => number {
  const precisions = new Map(ledger.commodities.map((c) => [c.id, c.precision]));
  return (commodity) => precisions.get(commodity) ?? 0;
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

/** The display name of an account or entity in place of its ID, when `names` is on. */
export function shownName(
  ledger: Hueke,
  names: boolean,
): { readonly account: (id: Id) => string; readonly entity: (id: Id) => string } {
  if (!names) return { account: (id) => id, entity: (id) => id };
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a.displayName ?? a.id]));
  const entities = new Map(ledger.entities.map((e) => [e.id, e.displayName ?? e.id]));
  return {
    account: (id) => accounts.get(id) ?? id,
    entity: (id) => entities.get(id) ?? id,
  };
}

/**
 * A commodity as a list names it: its code, followed by ` · ` and its display name when it has
 * one, as `TWSE:0050 · Yuanta Taiwan 50`.
 */
export function commodityTitle(ledger: Hueke, id: string): string {
  const name = ledger.commodities.find((c) => c.id === id)?.displayName;
  return name === undefined ? id : `${id} · ${name}`;
}

/**
 * A value written through a commodity's format, as Core's CLI writes a table amount: `{amount}`,
 * `{code}`, `{leaf}` (the code's last segment) and `{name}` (the display name, else the code).
 */
export function formatted(commodity: Commodity, value: string): string {
  const fields: Readonly<Record<string, string>> = {
    amount: value,
    code: commodity.id,
    leaf: commodity.id.slice(commodity.id.lastIndexOf(":") + 1),
    name: commodity.displayName ?? commodity.id,
  };
  return (commodity.format ?? "{amount} {code}").replace(
    /\{(amount|code|leaf|name)\}/g,
    (_, key: string) => fields[key] ?? "",
  );
}
