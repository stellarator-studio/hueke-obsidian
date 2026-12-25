// A text field that lists, while it has the focus, values to take in one press: those the ledger
// uses already, narrowed as a text is typed. Anything else can be typed as well. The list floats
// under the field; in a sheet it is over the fields, away from the keyboard.

import { clear, createDiv, createEl } from "../../dom";
import type { PickerItem } from "../../items";
import { openBelow } from "./floating";
import { matches, rowText } from "./items";

/** How many values are listed at most; typing finds the others. */
const MOST = 50;

interface SuggestOptions {
  readonly value: string;
  /** What the text is, also shown while it is empty. */
  readonly label: string;
  readonly cls?: string;
  /**
   * Only a listed value will do, such as a time zone: Enter takes the one typed, else the first
   * found.
   */
  readonly listed?: boolean;
  /** An example of the text, shown while it is empty in place of what it is. */
  readonly placeholder?: string;
  /**
   * A new value is the usual one, such as a new account's name: nothing is listed until something
   * is typed or the down arrow asks for it, and Escape then closes the list alone.
   */
  readonly quiet?: boolean;
  /** Taking a value does more than typing it: one typed in full stays listed. */
  readonly acts?: boolean;
  /** The values to list, best first, asked for each time the list is drawn. */
  items(): readonly PickerItem[];
  /** Runs on every change of the text, typed or taken from the list. */
  onInput(text: string): void;
  /** Runs once a value is taken from the list. */
  onChoose?(): void;
}

/** Draws the field with its list; returns the text field. */
export function suggestInput(parent: HTMLElement, o: SuggestOptions): HTMLInputElement {
  const box = createDiv(parent, { cls: "hueke-suggest" });
  const input = createEl(box, "input", {
    type: "text",
    cls: o.cls ?? "",
    value: o.value,
    placeholder: o.placeholder ?? o.label,
    attr: {
      "aria-label": o.label,
      role: "combobox",
      "aria-expanded": "false",
      autocomplete: "off",
    },
  });
  const drop = createDiv(box, { cls: "hueke-picker-drop" });
  drop.hidden = true;
  const list = createDiv(drop, { cls: "hueke-picker-list", attr: { role: "listbox" } });
  /** Whether the text was typed since the field got the focus; until then all are listed. */
  let typed = false;
  let rows: HTMLElement[] = [];
  /** The row the arrow keys are at; none at first. */
  let at = -1;
  const setOpen = (open: boolean): void => {
    drop.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
  };
  const choose = (id: string): void => {
    input.value = id;
    typed = false;
    o.onInput(id);
    setOpen(false);
    o.onChoose?.();
  };
  const show = (): void => {
    clear(list);
    at = -1;
    const query = typed ? input.value.trim() : "";
    const found = o
      .items()
      .filter((i) => query === "" || matches(i, query))
      .slice(0, MOST);
    rows = found.map((item) => {
      const row = createDiv(list, {
        cls: `hueke-picker-row${item.id === input.value ? " is-selected" : ""}`,
        attr: { role: "option", "data-id": item.id, title: item.title ?? item.id },
      });
      rowText(row, item);
      // The focus stays in the text, which would close the field with it.
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      row.addEventListener("click", () => {
        choose(item.id);
      });
      return row;
    });
    if (o.listed && query !== "") {
      // The value typed in full, though others have it in them.
      at = Math.max(
        0,
        found.findIndex((i) => i.id === query),
      );
      rows[at]?.classList.add("is-at");
    }
    const was = !drop.hidden;
    // Typed in full already, there is nothing left to take.
    const complete = !o.acts && typed && found.length === 1 && found[0]?.id === query;
    setOpen(found.length > 0 && !complete);
    if (!drop.hidden && !was && !box.closest(".hueke-sheet")) openBelow(drop);
  };
  /** One value gives way to another whole: what is typed goes in its place, not within it. */
  const whole = (): void => {
    if (o.listed && !typed && input.ownerDocument.activeElement === input) input.select();
  };
  input.addEventListener("focus", () => {
    typed = false;
    if (!o.quiet) show();
    // After a tap has put the caret where it was, as no click may follow once the fields moved.
    window.setTimeout(whole);
  });
  input.addEventListener("click", () => {
    if (drop.hidden && !o.quiet) show();
    whole();
  });
  input.addEventListener("blur", () => {
    setOpen(false);
  });
  input.addEventListener("input", () => {
    typed = true;
    o.onInput(input.value);
    show();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (drop.hidden) show();
      rows[at]?.classList.remove("is-at");
      at = Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)));
      rows[at]?.classList.add("is-at");
      rows[at]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !drop.hidden) {
      const id = rows[at]?.dataset.id;
      if (id === undefined) return;
      e.preventDefault();
      // Enter alone ends the field.
      e.stopImmediatePropagation();
      choose(id);
    } else if (e.key === "Escape" && o.quiet && !drop.hidden) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  });
  return input;
}
