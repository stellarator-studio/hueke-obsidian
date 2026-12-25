// The figures of what is held, beside a commodity named once: values, unit prices and gains
// without their commodity, for the planning tab and the commodity dialog.

import type { Amount } from "@hueke/hueke";
import { HIDDEN } from "../../ledger/display";
import { roundedUnitPrice } from "../../ledger/format";
import { createSpan } from "../dom";
import { amountInto } from "./controls";
import { amountTone } from "./feed";
import type { PageContext } from "./context";
import { toneClasses } from "./timeline";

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
    cls: `hueke-amount${tone === "neutral" ? "" : toneClasses(tone, c.host.settings().colorBlind)}`,
    text: tone === "positive" ? "+" : "",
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
