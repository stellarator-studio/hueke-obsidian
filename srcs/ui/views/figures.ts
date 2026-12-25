// How amounts that go up or down are drawn everywhere: the color of a rise and a fall, a rise with
// a plus sign. Then the figures of what is held, beside a commodity named once: values, unit prices
// and gains without their commodity, for the planning tab and the commodity dialog.

import { compareValues, type Amount } from "@hueke/hueke";
import { HIDDEN } from "../../ledger/display";
import { roundedUnitPrice } from "../../ledger/format";
import { createSpan } from "../dom";
import { amountInto } from "./controls";
import type { PageContext } from "./context";

/** Whether an amount goes up or down, or has no sign. */
export type Tone = "positive" | "negative" | "neutral";

/**
 * An amount's tone, by its sign as shown for the account; neutral when it has no sign (`signed`),
 * is written as zero, or amounts are hidden.
 */
export function amountTone(
  c: PageContext,
  amount: Amount,
  account: string | undefined,
  signed: boolean,
): Tone {
  if (!signed || c.show.hidden) return "neutral";
  const sign = compareValues(c.show.shown(c.show.rounded(amount), account).value, "0");
  return sign > 0 ? "positive" : sign < 0 ? "negative" : "neutral";
}

/**
 * The classes of a tone, the heatmap's colors, blue and orange for the color-blind; none if
 * neutral.
 */
export const toneClasses = (tone: Tone, colorBlind: boolean): string =>
  tone === "neutral" ? "" : ` hueke-tone-${tone}${colorBlind ? " is-color-blind" : ""}`;

/** The text of an amount in its tone's color: a rise has a plus sign, as a fall has its own. */
export const tonedText = (tone: Tone, text: string): string =>
  tone === "positive" ? `+${text}` : text;

/** A value without its commodity, its exact value on hover when rounded. */
export function valueInto(c: PageContext, el: HTMLElement, a: Amount): void {
  const exact = c.show.exact(a);
  const span = createSpan(el, exact === undefined ? {} : { attr: { title: exact } });
  amountInto(span, c.show.value(a));
}

/** A gain in the colors of a rise and a fall, a rise with a plus sign. */
export function gainInto(
  c: PageContext,
  el: HTMLElement,
  a: Amount,
  write: (span: HTMLElement, a: Amount) => void,
): void {
  const tone = amountTone(c, a, undefined, true);
  const span = createSpan(el, {
    cls: `hueke-amount${toneClasses(tone, c.host.settings().colorBlind)}`,
    text: tonedText(tone, ""),
  });
  write(span, a);
}

/** A unit price without its commodity, all its places on hover. */
export function unitPriceInto(c: PageContext, el: HTMLElement, a: Amount): void {
  createSpan(el, {
    text: c.show.hidden ? HIDDEN : roundedUnitPrice(c.ledger, a),
    ...(!c.show.hidden && { attr: { title: c.show.asWritten(a) } }),
  });
}
