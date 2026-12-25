// Boxes that float over the page under what opened them, such as a picker's list or a date
// picker: they close on Escape or a press outside, and fit in the room left in the view.

import { createDiv } from "../../dom";

/**
 * Runs `close` on a press anywhere outside `root`, for a list floating over the page; returns a
 * function that stops it. It also stops once `root` is no longer in the page, as after a redraw.
 * Several elements may count as inside, such as a field and its list but not the room around them.
 */
export function closeOnOutside(
  root: HTMLElement | readonly HTMLElement[],
  close: () => void,
): () => void {
  // Not `instanceof`: an element of a popout window is of that window's classes.
  const roots: readonly HTMLElement[] = Array.isArray(root) ? root : [root];
  const [first] = roots;
  if (first === undefined) return () => {};
  const doc = first.ownerDocument;
  const listener = (e: Event): void => {
    const target = e.target as Node | null;
    if (!first.isConnected) stop();
    else if (!roots.some((r) => r.contains(target))) close();
  };
  const stop = (): void => {
    doc.removeEventListener("pointerdown", listener, true);
  };
  doc.addEventListener("pointerdown", listener, true);
  return stop;
}

/**
 * Keeps a floating list within the scrolling view it is in: as tall as the room left below its
 * top, so its end is not cut off where the page cannot be scrolled, as under the pinned header.
 */
export function fitBelow(el: HTMLElement): void {
  const view = el.closest(".hueke-view");
  if (!view) return;
  const room = view.getBoundingClientRect().bottom - el.getBoundingClientRect().top - MARGIN;
  el.style.maxHeight = `${String(Math.max(room, LEAST))}px`;
}

/**
 * `fitBelow` for a list that just opened, which in a form may reach past its end: the form gets as
 * much room under it as the list needs (`--hueke-list-room`), but not so much that a dialog that
 * showed the whole form has to scroll; the list is then shorter, and scrolls alone.
 */
export function openBelow(list: HTMLElement): void {
  const form = list.closest<HTMLElement>(".hueke-form");
  if (form && list.closest(".hueke-view")) {
    const leave = (room: number): void => {
      form.style.setProperty("--hueke-list-room", `${String(Math.max(room, 0))}px`);
    };
    const scroller = scrollerOf(form);
    /** How much of the dialog is out of sight. */
    const over = (): number => (scroller ? scroller.scrollHeight - scroller.clientHeight : 0);
    leave(0);
    // Out of the way, as what reaches past the form counts as its dialog's content.
    list.style.removeProperty("max-height");
    list.classList.add("is-measured");
    const whole = over() <= 0;
    list.classList.remove("is-measured");
    const room = list.getBoundingClientRect().bottom + MARGIN - form.getBoundingClientRect().bottom;
    leave(room);
    if (whole && over() > 0) leave(room - over());
  }
  fitBelow(list);
}

/** What scrolls an element: the nearest around it that can. */
function scrollerOf(el: HTMLElement): HTMLElement | undefined {
  const view = el.ownerDocument.defaultView;
  for (let up = el.parentElement; up; up = up.parentElement)
    if (/auto|scroll/.test(view?.getComputedStyle(up).overflowY ?? "")) return up;
  return undefined;
}

/** Space kept under a floating list, and the least height it gets, in pixels. */
const MARGIN = 8;
const LEAST = 120;

/**
 * A box floating under `parent`, over the page, that removes itself on Escape or a press outside
 * `parent` (which holds what opened it, so a press there is its own, such as to close it), then
 * calls `onClose`. That must not draw the page again: the press may be on something about to be
 * clicked.
 */
export function floating(
  parent: HTMLElement,
  cls: string,
  onClose: (by: "escape" | "outside") => void,
): HTMLElement {
  const box = createDiv(parent, { cls: `hueke-floating ${cls}` });
  const close = (by: "escape" | "outside"): void => {
    stop();
    box.remove();
    onClose(by);
  };
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close("escape");
  });
  const stop = closeOnOutside(parent, () => {
    close("outside");
  });
  return box;
}
