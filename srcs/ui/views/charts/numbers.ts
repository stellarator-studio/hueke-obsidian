// Amounts as numbers, for drawing only: the text shown is what the caller wrote with its presenter,
// but for percentages, which are of sizes.

/** A decimal ("-12.5") or fraction ("1000/3") as a number, for drawing only. */
export function toNumber(value: string): number {
  const [n = "0", d] = value.split("/");
  return d === undefined ? Number(n) : Number(n) / Number(d);
}

/** A rate at or above zero as a percentage: one decimal below 10%, `12%` from there. */
export function percentText(rate: number): string {
  const p = rate * 100;
  return `${p < 10 ? p.toFixed(1) : Math.round(p).toString()}%`;
}

/**
 * `part` as a share of `whole`, both decimal strings, as a percentage of their sizes (`percentText`):
 * `"25"` of `"-200"` is `12.5%`. Undefined when `whole` is zero.
 */
export function ratioText(part: string, whole: string): string | undefined {
  const base = Math.abs(toNumber(whole));
  return base > 0 ? percentText(Math.abs(toNumber(part)) / base) : undefined;
}

/**
 * The widths of bars for values, decimal strings, as CSS percentages of the largest size among
 * them; every width is `0` when all are zero.
 */
export function barWidths(values: readonly string[]): string[] {
  const sizes = values.map((v) => Math.abs(toNumber(v)));
  const most = Math.max(0, ...sizes);
  return sizes.map((n) => (most > 0 ? `${String((n / most) * 100)}%` : "0"));
}
