// A sheet from the bottom of the window, the rest dimmed: what a touch screen opens in place of a
// box under a field, so it has the whole width and stays above the keyboard. The date picker's, a
// form's fields, and a choice picker's with its search at the bottom and the list growing up from
// it.

import { t } from "../../../i18n";
import { createDiv, createSpan } from "../../dom";
import { iconButton } from "../controls";
import { choicePicker, type ChoiceOptions } from "./choice";

/** How much of the window a keyboard takes at least, in pixels. */
const KEYBOARD = 80;
/** What the phone's app says as its keyboard comes and goes. */
const KEYBOARD_EVENTS = [
  "keyboardWillShow",
  "keyboardDidShow",
  "keyboardWillHide",
  "keyboardDidHide",
] as const;
/** How long a keyboard takes to come or go, in milliseconds. */
const KEYBOARD_MOVES = 400;
/** How often an open sheet checks that its field is still there, in milliseconds. */
const GONE_CHECK = 500;

/** How long a sheet takes to slide in, and to slide out, in milliseconds. */
const SLIDE_IN = 280;
const SLIDE_OUT = 200;

/**
 * Slides a sheet in from the window's bottom edge while the rest dims, or out again; `done` once
 * it is there, at once where nothing is to move. Once in, nothing of the animation stays on the
 * sheet: iOS draws the caret of a text field inside a moved box in the wrong place.
 */
function slide(sheet: HTMLElement, cover: HTMLElement, out: boolean, done?: () => void): void {
  const still = sheet.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)");
  if (typeof sheet.animate !== "function" || still?.matches === true) {
    done?.();
    return;
  }
  const timing: KeyframeAnimationOptions = {
    duration: out ? SLIDE_OUT : SLIDE_IN,
    easing: out ? "ease-in" : "cubic-bezier(0.2, 0.8, 0.2, 1)",
    direction: out ? "reverse" : "normal",
    fill: out ? "forwards" : "none",
  };
  cover.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  const moving = sheet.animate([{ translate: "0 100%" }, { translate: "0 0" }], timing);
  if (!done) return;
  moving.addEventListener("finish", done);
  moving.addEventListener("cancel", done);
}

/** Whether the window is used by touch: no hover, and a keyboard that covers half of it. */
export function isTouch(el: HTMLElement): boolean {
  return el.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches === true;
}

interface SheetOptions {
  /** What it is for, its title. */
  readonly label: string;
  /** Closing it: its ×, a press on the dimmed rest, or Escape. It calls `remove`. */
  onClose(): void;
  /**
   * The field went, as when the page is drawn again after a file changed or the view closed: the
   * sheet goes with it, and nothing is to be done with what was in it. It calls `remove`.
   */
  onGone(): void;
}

interface BottomSheet {
  readonly el: HTMLElement;
  /** Marks the sheet (`is-typing`) while the keyboard is up for a text in it. */
  typing(text: HTMLElement): void;
  remove(): void;
}

/**
 * The keyboard's height as Obsidian's phone app gives it, in pixels: the app keeps its page as it
 * is under the keyboard, so nothing else tells. 0 elsewhere. The styles read it by themselves.
 */
function keyboardHeight(doc: Document): number {
  const style = doc.defaultView?.getComputedStyle(doc.documentElement);
  return Number.parseFloat(style?.getPropertyValue("--keyboard-height") ?? "") || 0;
}

/**
 * A press on `el` leaves the focus where it is. In a sheet, the keyboard would go with the focus
 * and the sheet move under the finger, and what was pressed would get no click.
 */
export function keepFocus(el: HTMLElement): void {
  el.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });
}

/** Opens a sheet for a field, `anchor`. */
export function bottomSheet(anchor: HTMLElement, o: SheetOptions): BottomSheet {
  const doc = anchor.ownerDocument;
  const win = doc.defaultView;
  // In the dialog the field is in, if any: Obsidian takes the focus back from anything outside it,
  // and with the focus the keyboard.
  const host = anchor.closest<HTMLElement>(".modal-container") ?? doc.body;
  const cover = createDiv(host, { cls: "hueke-sheet-cover" });
  const el = createDiv(host, {
    cls: "hueke-sheet",
    attr: { role: "dialog", "aria-modal": "true", "aria-label": o.label },
  });
  const head = createDiv(el, { cls: "hueke-sheet-head" });
  createSpan(head, { cls: "hueke-sheet-title", text: o.label });
  iconButton(head, "x", t("date.close"), () => {
    o.onClose();
  });
  for (const x of [cover, head]) keepFocus(x);
  // On a click, not the press before it: the sheet gone, the click would land on what is under it.
  cover.addEventListener("click", () => {
    o.onClose();
  });
  // Escape closes it wherever the focus is, as after a redraw dropped the focused cell.
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    o.onClose();
  };
  doc.addEventListener("keydown", escape, true);
  // Kept above the keyboard, where the window's visible part ends. While the keyboard is up for
  // the text, the sheet is marked; once it goes down, as by a phone's back button, which leaves
  // the focus in the text, it no longer is.
  let text: HTMLElement | undefined;
  const view = win?.visualViewport ?? undefined;
  const fullHeight = win?.innerHeight ?? 0;
  const place = (): void => {
    const height = win?.innerHeight ?? 0;
    const below = view ? Math.max(0, height - view.height - view.offsetTop) : 0;
    el.style.setProperty("--hueke-sheet-below", `${String(below)}px`);
    const covered = Math.max(below, keyboardHeight(doc));
    el.classList.toggle("is-raised", covered > 0);
    const keyboard = covered > KEYBOARD || height < fullHeight - KEYBOARD;
    el.classList.toggle("is-typing", keyboard && text !== undefined && doc.activeElement === text);
  };
  view?.addEventListener("resize", place);
  view?.addEventListener("scroll", place);
  win?.addEventListener("resize", place);
  let moving: number | undefined;
  const moved = (): void => {
    place();
    window.clearTimeout(moving);
    moving = window.setTimeout(place, KEYBOARD_MOVES);
  };
  for (const name of KEYBOARD_EVENTS) win?.addEventListener(name, moved);
  place();
  slide(el, cover, false);
  const watch = win?.setInterval(() => {
    if (!anchor.isConnected) o.onGone();
  }, GONE_CHECK);
  return {
    el,
    typing(input) {
      text = input;
      input.addEventListener("focus", place);
      input.addEventListener("blur", place);
    },
    remove() {
      win?.clearInterval(watch);
      doc.removeEventListener("keydown", escape, true);
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
      win?.removeEventListener("resize", place);
      window.clearTimeout(moving);
      for (const name of KEYBOARD_EVENTS) win?.removeEventListener(name, moved);
      // Taken away with the focus in it, a phone may leave its keyboard up.
      const focused = doc.activeElement as HTMLElement | null;
      if (focused && el.contains(focused)) focused.blur();
      // While it slides out, presses go to what is under it.
      for (const x of [cover, el]) {
        x.classList.add("is-closing");
        x.setAttribute("inert", "");
      }
      slide(el, cover, true, () => {
        cover.remove();
        el.remove();
      });
    },
  };
}

/**
 * A choice picker in a sheet: the search at the bottom, above the keyboard and with the focus, and
 * the list over it. Choosing one value closes it; for several it stays until closed.
 */
export function sheetPicker(
  anchor: HTMLElement,
  label: string,
  o: Omit<ChoiceOptions, "boxed">,
): void {
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    sheet.remove();
    o.onClose?.();
  };
  const sheet = bottomSheet(anchor, {
    label,
    onClose: close,
    onGone: () => {
      closed = true;
      sheet.remove();
    },
  });
  sheet.el.classList.add("hueke-sheet-picker");
  choicePicker(sheet.el, { ...o, boxed: true, onClose: close });
}
