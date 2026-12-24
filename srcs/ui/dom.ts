// Building elements without a platform's DOM extensions, so the views run in Obsidian and in a
// plain browser page alike.

import { messageOf } from "../ledger/format";

interface ElementInfo {
  readonly cls?: string;
  readonly text?: string;
  readonly attr?: Readonly<Record<string, string>>;
  readonly type?: string;
  readonly value?: string;
  readonly placeholder?: string;
}

/** A new element at the end of `parent`. */
export function createEl<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  info: ElementInfo = {},
): HTMLElementTagNameMap[K] {
  const e = parent.ownerDocument.createElement(tag);
  const cls = info.cls?.trim() ?? "";
  if (cls !== "") e.className = cls;
  if (info.text !== undefined) e.textContent = info.text;
  for (const [name, value] of Object.entries(info.attr ?? {})) e.setAttribute(name, value);
  if (info.type !== undefined) e.setAttribute("type", info.type);
  if (info.value !== undefined) e.setAttribute("value", info.value);
  if (info.placeholder !== undefined) e.setAttribute("placeholder", info.placeholder);
  parent.appendChild(e);
  return e;
}

export function createDiv(parent: HTMLElement, info: ElementInfo = {}): HTMLDivElement {
  return createEl(parent, "div", info);
}

export function createSpan(parent: HTMLElement, info: ElementInfo = {}): HTMLSpanElement {
  return createEl(parent, "span", info);
}

/** Why something could not be drawn, such as a time Core rejects: the error's message. */
export function errorBox(parent: HTMLElement, e: unknown): HTMLDivElement {
  return createDiv(parent, {
    cls: "hueke-error",
    text: messageOf(e),
  });
}

/** Removes every child. */
export function clear(e: HTMLElement): void {
  e.replaceChildren();
}

/**
 * Makes an element act from the keyboard as a link (Enter) or a button (Enter or Space) does, for
 * one that has a click of its own. Only while the focus is on it, not on something inside it, such
 * as a chip on a card.
 */
export function pressable(e: HTMLElement, run: () => void, role: "link" | "button" = "link"): void {
  // A role already given, such as an option of a list, stays.
  if (!e.hasAttribute("role")) e.setAttribute("role", role);
  e.setAttribute("tabindex", "0");
  e.addEventListener("keydown", (ev) => {
    if (ev.target !== e) return;
    if (ev.key !== "Enter" && !(role === "button" && ev.key === " ")) return;
    ev.preventDefault();
    run();
  });
}

/**
 * Makes an element act on a click and from the keyboard (`pressable`). One `inside` something that
 * acts on a click too, such as a chip on a card, keeps its click from it.
 */
export function activatable(
  e: HTMLElement,
  run: () => void,
  role: "link" | "button" = "link",
  o: { readonly inside?: boolean } = {},
): void {
  pressable(e, run, role);
  e.addEventListener("click", (ev) => {
    if (o.inside === true) ev.stopPropagation();
    run();
  });
}
