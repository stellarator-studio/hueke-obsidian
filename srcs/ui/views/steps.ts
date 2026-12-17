// Long lists drawn a step at a time: the first step at once, the next when the end of the list
// comes near the bottom of the view, or when the button after it is clicked. Drawing a few
// thousand items at once took seconds, as an account's postings on a timeline, or a catalog's
// hundreds of entities.

import { createEl } from "../dom";

export interface Steps {
  /**
   * Items to draw at once, such as those drawn before the view was drawn again; at least a step.
   */
  readonly shown: number;
  /** Told how many items are drawn after each step, to keep them in the view's state. */
  readonly onShown: (count: number) => void;
}

interface StepOptions extends Steps {
  /** How many items a step draws. */
  readonly step: number;
  /** The button's text, with how many items are left to draw. */
  readonly more: (left: number) => string;
  /** The box the list scrolls in, when not the view, such as a picker's list. */
  readonly scroller?: HTMLElement;
}

/**
 * Draws `items` into `el` with `draw`, a step at a time; the button goes right after `el`.
 * Returns what draws every item up to the one at `index`, such as to scroll to it.
 */
export function drawInSteps<T>(
  el: HTMLElement,
  items: readonly T[],
  draw: (item: T) => void,
  o: StepOptions,
): (index: number) => void {
  let drawn = 0;
  let observer: IntersectionObserver | undefined;
  const more = createEl(el, "button", { cls: "hueke-step-more" });
  el.after(more);
  const step = (count: number): void => {
    const end = Math.min(drawn + count, items.length);
    for (; drawn < end; drawn++) {
      const item = items[drawn];
      if (item !== undefined) draw(item);
    }
    o.onShown(drawn);
    if (drawn >= items.length) {
      observer?.disconnect();
      more.remove();
      return;
    }
    more.textContent = o.more(items.length - drawn);
    // Observing again checks at once, so a step that leaves the end in sight draws the next.
    if (observer) {
      observer.unobserve(more);
      observer.observe(more);
    }
  };
  more.addEventListener("click", () => {
    step(o.step);
  });
  const Observer = el.ownerDocument.defaultView?.IntersectionObserver;
  if (Observer)
    observer = new Observer(
      (entries) => {
        // The view was drawn again without this list.
        if (!more.isConnected) observer?.disconnect();
        else if (entries.some((e) => e.isIntersecting)) step(o.step);
      },
      o.scroller ? { root: o.scroller, rootMargin: "200px 0px" } : { rootMargin: "1000px 0px" },
    );
  step(Math.max(o.shown, o.step));
  return (index) => {
    if (index >= drawn) step(index + 1 - drawn);
  };
}
