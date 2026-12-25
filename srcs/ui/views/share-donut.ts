// A donut of income or expense by category, as the overview and a primary tag's query draw it: the
// largest shares, the smallest folded into "other", with the side's total in the hole.

import { type Amount, compareValues, sumValues } from "@hueke/hueke";
import type { Share } from "../../ledger/dashboard";
import { t } from "../../i18n";
import { negate } from "../../ledger/display";
import { createDiv } from "../dom";
import { type Slice, donutChart } from "./charts/donut";
import type { PageContext } from "./context";
import { type Tone, amountTone, tonedText, toneClasses } from "./figures";

/** The most slices a donut has; smaller categories beyond them become one "other" slice. */
const SLICES = 7;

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

/**
 * One side's donut of `shares` in one commodity, or a line saying it has none. The total in the
 * hole adds up the shares, so it matches the legend; over it the side's name, with the commodity
 * when `named`, as where several donuts are in different commodities. A primary tag's share has a
 * chip after its name; every share but "other" opens with `open`.
 */
export function shareDonut(
  c: PageContext,
  el: HTMLElement,
  shares: readonly Share[],
  side: "income" | "expense",
  commodity: string,
  root: string | undefined,
  open: (share: Share) => void,
  named = true,
): void {
  const { show } = c;
  const name = named ? `${t(`col.${side}`)} (${commodity})` : t(`col.${side}`);
  if (shares.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: `${name}: ${t("empty.postings")}` });
    return;
  }
  // Earned income is negative in the ledger; a share's size is what was earned or spent.
  const size = (a: Amount): string => (side === "income" ? negate(a).value : a.value);
  const total: Amount = { value: sumValues(shares.map((s) => s.amount.value)), commodity };
  const blind = c.host.settings().colorBlind;
  const tone = (a: Amount): Tone => amountTone(c, a, root, true);
  const slices: Slice[] = folded(shares, size).map((s, i) => {
    const other = s.account === "" && s.primaryTag === undefined;
    return {
      name: other ? t("overview.other") : s.name,
      value: size(s.amount),
      // Without the commodity, which is over the chart or in the donut's name; a rise has a plus
      // sign.
      text: tonedText(tone(s.amount), show.value(s.amount, root)),
      negative: show.negative(s.amount, root),
      // In the colors of money in and out, as the figures over the chart have them.
      amountCls: toneClasses(tone(s.amount), blind),
      cls: other ? "hueke-slice-other" : `hueke-slice-${String(i)}`,
      ...(s.primaryTag !== undefined && { chip: t("overview.tagChip") }),
      ...(!other && {
        onOpen: () => {
          open(s);
        },
      }),
    };
  });
  donutChart(el, slices, { label: name, text: show.value(total, root) }, show.hidden);
}
