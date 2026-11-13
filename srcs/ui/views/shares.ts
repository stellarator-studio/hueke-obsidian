// A donut of income or expense by category, as the overview and a primary tag's query draw it:
// the largest shares, the smallest folded into "other", with the side's total in the hole.

import { compareValues, sumValues, type Amount } from "@hueke/hueke";
import { t } from "../../i18n";
import type { Share } from "../../ledger/dashboard";
import { negate } from "../../ledger/display";
import { createDiv } from "../dom";
import { donutChart, type Slice } from "./chart";
import type { PageContext } from "./page";

/** The most slices a donut has; smaller categories beyond them become one "other" slice. */
const SLICES = 7;

/**
 * One side's donut of `shares` in one commodity, or a line saying it has none. The total in the
 * hole adds up the shares, so it matches the legend. A primary tag's share has a chip after its
 * name; every share but "other" opens with `open`.
 */
export function shareDonut(
  c: PageContext,
  el: HTMLElement,
  shares: readonly Share[],
  side: "income" | "expense",
  commodity: string,
  root: string | undefined,
  open: (share: Share) => void,
): void {
  const { show } = c;
  const name = `${t(`col.${side}`)} (${commodity})`;
  if (shares.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: `${name}: ${t("empty.postings")}` });
    return;
  }
  // Earned income is negative in the ledger; a share's size is what was earned or spent.
  const size = (a: Amount): string => (side === "income" ? negate(a).value : a.value);
  const total: Amount = { value: sumValues(shares.map((s) => s.amount.value)), commodity };
  const slices: Slice[] = folded(shares, size).map((s, i) => {
    const other = s.account === "" && s.primaryTag === undefined;
    return {
      name: other ? t("overview.other") : s.name,
      value: size(s.amount),
      text: show.amount(s.amount, root),
      negative: show.negative(s.amount, root),
      cls: other ? "hueke-slice-other" : `hueke-slice-${String(i)}`,
      ...(s.primaryTag !== undefined && { chip: t("overview.tagChip") }),
      ...(!other && {
        onOpen: () => {
          open(s);
        },
      }),
    };
  });
  donutChart(el, slices, { label: name, text: show.value(total, root) });
}

/**
 * The shares from largest to smallest; beyond `SLICES`, the smallest become one share with an
 * empty account and no primary tag, "other".
 */
function folded(shares: readonly Share[], size: (a: Amount) => string): Share[] {
  const sorted = [...shares].sort((a, b) => compareValues(size(b.amount), size(a.amount)));
  if (sorted.length <= SLICES) return sorted;
  const kept = sorted.slice(0, SLICES - 1);
  const rest = sorted.slice(SLICES - 1);
  const first = rest[0];
  if (!first) return kept;
  const value = sumValues(rest.map((s) => s.amount.value));
  return [...kept, { account: "", name: "", amount: { value, commodity: first.amount.commodity } }];
}
