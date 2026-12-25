// The chips of a form: each value is a chip, and what has none yet a dashed one, such as
// "+ Tag". Pressing a chip puts its field in its place, with the focus: a search list, a text, a
// date, an amount; leaving it, or Enter, brings the chip back, and its × takes the value away.
// So a form shows what it holds in a few lines, and a field only while it is used.

import { t } from "../../i18n";
import type { PickerItem } from "../items";
import { activatable, clear, createDiv, createEl, createSpan } from "../dom";
import type { Host } from "../host";
import { icon } from "../icons";
import type { LineParts } from "../../ledger/breakdown-lines";
import { clockNow, halfWidth, readClock, typedAmount } from "../../ledger/input";
import { RATE_MARKS } from "../../ledger/notes";
import { zoneName } from "../../ledger/timeline";
import { amountInto, button, iconButton, tabStrip } from "./controls";
import { choicePicker, type ChoiceOptions } from "./pickers/choice";
import { clockWheel } from "./pickers/clock";
import { onTyping } from "./pickers/items";
import { bottomSheet, isTouch, keepFocus, sheetPicker } from "./pickers/sheet";
import { suggestInput } from "./pickers/suggest";

/** How long after a press, or after the focus left, the chips come back, in milliseconds. */
const SETTLE = 50;

/** A chip and its field, one in place of the other. */
export interface Place {
  readonly box: HTMLElement;
  /** Shows the field. */
  open(): void;
}

export interface InnerPlace extends Place {
  /** Where the dashed chip goes: in the box, unless it was given another place. */
  readonly adds: HTMLElement;
  /** Shows the chips, as the values are now. */
  close(): void;
  /**
   * Shows the chips once the press that left the field is over: the form may move as the chips
   * come back, and what was pressed, such as a button under it, must not before its click.
   */
  leave(): void;
}

/** The dashed chip's text for a field, such as "+ Description". */
export function addText(field: string): string {
  return t("form.add", { field });
}

/** What the chips of an optional value take. */
export interface AddPlace {
  /**
   * A place of its own for the dashed chip, such as in a row with those of other fields; with the
   * values by default. It holds nothing else.
   */
  readonly adds?: HTMLElement;
}

/**
 * Draws the chips, or the field once opened, in a box of their own, and the dashed chip in `adds`
 * where that is given. The field may return whether it stays though the focus left it, such as
 * while a sheet over the page is open for it.
 */
export function inPlace(
  parent: HTMLElement,
  cls: string | undefined,
  chips: (p: InnerPlace) => void,
  field: (p: InnerPlace) => (() => boolean) | undefined,
  adds?: HTMLElement,
): InnerPlace {
  const box = createDiv(parent, { cls: `hueke-chip-field ${cls ?? ""}` });
  const empty = (): void => {
    clear(box);
    if (adds) clear(adds);
  };
  const doc = box.ownerDocument;
  let editing = false;
  let pressed = false;
  let leaving = false;
  let stays: (() => boolean) | undefined;
  const later = (): void => {
    window.setTimeout(() => {
      if (leaving && box.isConnected) p.close();
    }, SETTLE);
  };
  const down = (): void => {
    if (box.isConnected) pressed = true;
    else stop();
  };
  const up = (): void => {
    pressed = false;
    if (leaving) later();
  };
  const stop = (): void => {
    doc.removeEventListener("pointerdown", down, true);
    doc.removeEventListener("pointerup", up, true);
    doc.removeEventListener("pointercancel", up, true);
  };
  const p: InnerPlace = {
    box,
    adds: adds ?? box,
    open() {
      if (editing) return;
      // First, as clearing the box takes the focus from the chip, which leaves no field.
      empty();
      editing = true;
      pressed = false;
      leaving = false;
      // Before the field's own listeners, so a press is known by the time it closes a list.
      doc.addEventListener("pointerdown", down, true);
      doc.addEventListener("pointerup", up, true);
      doc.addEventListener("pointercancel", up, true);
      box.classList.add("is-editing");
      // While it is set up the focus may move on, as to the sheet a date opens at once.
      stays = () => true;
      stays = field(p);
    },
    close() {
      const focused = box.contains(doc.activeElement);
      // First, as clearing the box takes the focus out of it, which leaves the field.
      editing = false;
      leaving = false;
      stop();
      empty();
      box.classList.remove("is-editing");
      chips(p);
      if (!focused) return;
      const chip = [box, p.adds].map((x) => x.querySelector<HTMLElement>(".hueke-chip-edit"));
      chip.find((x) => x !== null)?.focus();
    },
    leave() {
      if (!editing || leaving) return;
      leaving = true;
      if (!pressed) later();
    },
  };
  // Back in the field before its chip came back: it stays.
  box.addEventListener("focusin", () => {
    leaving = false;
  });
  // Once for the box, which stays as its fields come and go.
  box.addEventListener("focusout", (e) => {
    if (box.contains(e.relatedTarget as Node | null)) return;
    if (stays?.() !== true) p.leave();
  });
  chips(p);
  return p;
}

/** Enter and Escape in a text bring its chip back; Escape does not close the dialog. */
function onDone(
  field: HTMLElement,
  close: () => void,
  keys: readonly string[] = ["Enter", "Escape"],
): void {
  field.addEventListener("keydown", (e) => {
    if (!keys.includes(e.key) || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
}

/**
 * Gives a text the focus, with what is in it selected. In a sheet nothing scrolls for it: the
 * sheet is where it is seen, and what is behind it stays still.
 */
function take(field: HTMLInputElement | HTMLTextAreaElement): void {
  field.focus({ preventScroll: field.closest(".hueke-sheet") !== null });
  field.select();
}

/** A dashed chip, which asks for a value. */
export function addChip(parent: HTMLElement, text: string, run: () => void): HTMLElement {
  const chip = createSpan(parent, { cls: "hueke-chip hueke-chip-add hueke-chip-edit", text });
  activatable(chip, run, "button");
  return chip;
}

interface ValueChipOptions {
  /** Classes of its own, such as a primary tag's, as on a card. */
  readonly cls?: string;
  /** Draws the value, in place of its text alone, such as an amount with its commodity small. */
  readonly draw?: (value: HTMLElement) => void;
  /** The account type whose colored dot goes before it, as before an account anywhere. */
  readonly marker?: string;
  readonly title?: string;
  /** Pressing the value; without it the chip only shows it. */
  readonly edit?: () => void;
  /** Its ×; without it the value stays. */
  readonly remove?: () => void;
  /** A small ▾ at its end: pressing it opens a list or a menu. */
  readonly arrow?: boolean;
}

/** A chip of a value. */
export function valueChip(parent: HTMLElement, text: string, o: ValueChipOptions): HTMLElement {
  const chip = createSpan(parent, {
    cls: `hueke-chip hueke-chip-value ${o.cls ?? ""}`,
    attr: { title: o.title ?? text },
  });
  if (o.marker !== undefined) createSpan(chip, { cls: `hueke-tree-marker hueke-type-${o.marker}` });
  const value = createSpan(chip, { cls: "hueke-chip-text" });
  if (o.draw) o.draw(value);
  else value.textContent = text;
  const { edit } = o;
  if (edit) {
    value.classList.add("hueke-chip-edit");
    activatable(value, edit, "button");
    // Beside the text as well, such as on its dot: only the × does something else.
    chip.classList.add("is-edited");
    chip.addEventListener("click", (e) => {
      const target = e.target as Element;
      if (!value.contains(target) && !target.closest(".hueke-chip-remove")) edit();
    });
  }
  if (o.remove) removeMark(chip, o.remove);
  if (o.arrow) icon(createSpan(chip, { cls: "hueke-menu-chevron" }), "chevron-down");
  return chip;
}

/**
 * Room for a × where a chip has none, unseen, so amounts in a column end where the others' numbers
 * do.
 */
function unremovable(chip: HTMLElement): void {
  createSpan(chip, {
    cls: "hueke-chip-remove hueke-chip-spacer",
    text: "×",
    attr: { "aria-hidden": "true" },
  });
}

/** The × after a value, which takes it away. */
function removeMark(parent: HTMLElement, run: () => void): void {
  const remove = createSpan(parent, {
    cls: "hueke-chip-remove",
    text: "×",
    attr: { "aria-label": t("filter.remove") },
  });
  activatable(remove, run, "button");
}

export interface ChipFieldOptions extends AddPlace {
  readonly items: readonly PickerItem[];
  readonly selected: readonly string[];
  /** The dashed chip's text, such as "+ Entity". */
  readonly add: string;
  /** One value at most: the dashed chip is there only while none is chosen. */
  readonly single?: boolean;
  /** Several values, but chosen one at a time: the list closes with each, as for entities. */
  readonly oneByOne?: boolean;
  /** The value has no ×, such as a posting's account: choosing again replaces it. */
  readonly fixed?: boolean;
  /** A small ▾ at the end of a value's chip, as where it stands alone as a setting. */
  readonly arrow?: boolean;
  /** Choosing an item covers the items under it; a chip pressed then opens the whole list. */
  readonly nested?: boolean;
  /** A tree gone through one level at a time, with the name of its top. */
  readonly levels?: string;
  /** Adds an item there is none for in a way of its own; `take` then chooses it. */
  readonly newItem?: {
    readonly text: string;
    run(name: string, take: (id: string) => void): void;
  };
  /** Whether a text no item has can be a new value; it can by default. */
  readonly create?: boolean;
  readonly cls?: string;
  /** Classes of a value's chip, such as a primary tag's. */
  readonly chip?: string;
  /** Draws a value's chip as a card does, such as an entity's; its × then goes beside it. */
  readonly card?: (parent: HTMLElement, id: string) => void;
  /** The account type of a value, for the dot before it. */
  readonly marker?: (id: string) => string;
  /** The value a new text stands for, such as `trip` for `#trip`; the text by default. */
  readonly read?: (text: string) => string;
  /** Why a text cannot be a new value; none when it can. */
  readonly problem?: (value: string) => string | undefined;
  /**
   * On a touch screen the list opens in a sheet with this title, at the bottom of the window, in
   * place of the chip.
   */
  readonly sheet: string;
  /**
   * How a value is written on its chip, such as `@NAT`; by default as its item is labelled, or
   * itself without one; of a tree gone through by `levels`, itself.
   */
  readonly label?: (id: string) => string;
  onChange(selected: readonly string[]): void;
  /** For one value: runs once it is chosen and its chip is back, such as to ask for the next. */
  onChosen?(): void;
}

/** The least width of a field laid over its chip, in pixels: room to type and to read the list. */
const OVER_WIDTH = 288;

/** Where a box's chips are, though the box itself takes no room among them; none without any. */
function chipsBox(box: HTMLElement): Rect | undefined {
  const rects = [...box.children].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0);
  if (rects.length === 0) return undefined;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  return {
    left,
    width: Math.max(...rects.map((r) => r.right)) - left,
    height: Math.max(...rects.map((r) => r.bottom)) - top,
  };
}

interface Rect {
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Keeps a field's box as large as the chips it held, `chip`, and lays its search list over it,
 * wider where the chips are narrow, but within the form or the row it is in.
 */
function over(box: HTMLElement, chip: Rect): void {
  const picker = box.querySelector<HTMLElement>(":scope > .hueke-picker");
  if (!picker) return;
  box.classList.add("is-over");
  box.style.width = `${String(chip.width)}px`;
  box.style.height = `${String(chip.height)}px`;
  const room = (box.closest(".hueke-form") ?? box.parentElement)?.getBoundingClientRect();
  const width = Math.min(Math.max(chip.width, OVER_WIDTH), room ? room.width : Infinity);
  // Moved back where it would reach past the room's end.
  const shift = room ? Math.min(0, room.right - (chip.left + width)) : 0;
  picker.style.width = `${String(width)}px`;
  picker.style.left = `${String(shift)}px`;
}

/** Puts a box back as its chips need it. */
function unover(box: HTMLElement): void {
  if (!box.classList.contains("is-over")) return;
  box.classList.remove("is-over");
  box.style.removeProperty("width");
  box.style.removeProperty("height");
}

/**
 * Values chosen from a list, such as a transaction's entities or tags, or an account from the
 * tree of accounts: a chip opens the same search list as the panel of conditions, which also
 * takes a new value typed.
 */
export function chipField(parent: HTMLElement, o: ChipFieldOptions): Place {
  let selected = [...o.selected];
  /** The value whose chip was pressed, which the next chosen replaces; none to add one. */
  let replaced: string | undefined;
  const item = (id: string): PickerItem | undefined => o.items.find((i) => i.id === id);
  const label = o.label ?? ((id) => (o.levels === undefined ? (item(id)?.label ?? id) : id));
  const change = (next: readonly string[]): void => {
    selected = [...next];
    o.onChange(selected);
  };
  /** The search list, which ends by bringing the chips back: at once when chosen, or by `leave`. */
  const list = (p: InnerPlace, leave: () => void): ChoiceOptions => {
    let chosen = false;
    const now = replaced;
    const one = o.single === true || o.oneByOne === true || now !== undefined;
    /** One of several: the others are not offered again. */
    const alone = o.oneByOne === true || now !== undefined;
    const { newItem } = o;
    const take = (id: string): void => {
      change(o.single ? [id] : [...new Set([...selected, id])]);
      p.close();
      o.onChosen?.();
    };
    return {
      items: alone ? o.items.filter((i) => i.id === now || !selected.includes(i.id)) : o.items,
      selected: now !== undefined ? [now] : o.fixed || o.oneByOne ? [] : selected,
      placeholder: t("picker.search"),
      create: o.create !== false,
      ...(o.nested && { nested: true }),
      ...(o.levels !== undefined && { levels: o.levels }),
      ...(newItem && {
        newItem: {
          text: newItem.text,
          run: (name) => {
            newItem.run(name, take);
          },
        },
      }),
      // Not in the field, so typing goes at once; marked in the list.
      ...(o.fixed && selected[0] !== undefined && { now: selected[0] }),
      label,
      ...(o.read && { read: o.read }),
      ...(o.problem && { problem: o.problem }),
      ...(one && { single: true }),
      onChange: (next) => {
        const all =
          now !== undefined
            ? selected.flatMap((s) => (s === now ? next : [s]))
            : o.oneByOne
              ? [...selected, ...next]
              : next;
        change([...new Set(all)]);
        chosen = next.length > 0;
      },
      onClose: () => {
        if (!one || !chosen) {
          leave();
          return;
        }
        p.close();
        o.onChosen?.();
      },
    };
  };
  /** A value's chip; pressed, it asks for another in its place. While one is chosen it only shows. */
  const drawValue = (p: InnerPlace, id: string, open?: (id: string) => void): void => {
    const edit = (): void => {
      open?.(id);
    };
    const remove = (): void => {
      change(selected.filter((s) => s !== id));
      p.close();
    };
    if (o.card) {
      const chip = createSpan(p.box, { cls: "hueke-chip-card" });
      o.card(chip, id);
      const card = chip.firstElementChild;
      if (open && card) {
        card.classList.add("hueke-chip-edit");
        activatable(card as HTMLElement, edit, "button");
      }
      if (open) removeMark(chip, remove);
      return;
    }
    valueChip(p.box, label(id), {
      // Not the value itself: an obligation's own name is never shown.
      title: item(id)?.title ?? label(id),
      ...(o.chip !== undefined && { cls: o.chip }),
      ...(o.marker && { marker: o.marker(id) }),
      ...(open && { edit }),
      ...(open && !o.fixed && { remove }),
      ...(open && o.arrow && { arrow: true }),
    });
  };
  /** Opens the list as a press on a chip does, for the value pressed: in a sheet on touch. */
  const show = (p: InnerPlace, id?: string): void => {
    replaced = o.single || o.nested ? undefined : id;
    if (!isTouch(p.box)) {
      // One value's field lies over its chip, which keeps its place: nothing around it moves.
      const chip = o.single ? chipsBox(p.box) : undefined;
      p.open();
      if (chip) over(p.box, chip);
      return;
    }
    sheetPicker(
      p.box,
      o.sheet,
      list(p, () => {
        p.close();
      }),
    );
  };
  const chips = (p: InnerPlace): void => {
    unover(p.box);
    const open = (id?: string): void => {
      show(p, id);
    };
    for (const id of selected) drawValue(p, id, open);
    if (!o.single || selected.length === 0)
      addChip(p.adds, o.add, () => {
        open();
      });
  };
  const field = (p: InnerPlace): undefined => {
    // The others stay where they are; chosen together, they are in the list's own field.
    const alone = o.oneByOne === true || replaced !== undefined;
    const at = replaced === undefined ? selected.length : selected.indexOf(replaced);
    if (alone) for (const id of selected.slice(0, at)) drawValue(p, id);
    choicePicker(p.box, {
      ...list(p, () => {
        p.leave();
      }),
    });
    if (alone) for (const id of selected.slice(at + 1)) drawValue(p, id);
    return undefined;
  };
  const place = inPlace(parent, o.cls, chips, field, o.adds);
  // Opened from elsewhere, as by its dashed chip.
  return {
    box: place.box,
    open: () => {
      show(place);
    },
  };
}

interface TextChipOptions extends AddPlace {
  readonly value: string;
  /** What the text is, such as "Description": on the dashed chip, and in the empty field. */
  readonly field: string;
  /** Values to list while it is typed, best first. */
  readonly items?: () => readonly PickerItem[];
  readonly cls?: string;
  /** How the text is written on its chip, such as `%trip`; as it is by default. */
  readonly label?: (value: string) => string;
  /** The value a text stands for, such as `trip` for `%trip`; the text, trimmed, by default. */
  readonly read?: (text: string) => string;
  /** On a touch screen it is typed in a sheet, above the keyboard. */
  readonly sheet?: boolean;
  /** Runs as the text is typed, with the value it stands for so far. */
  onChange(value: string): void;
}

/** A short text, such as a description. */
export function textChip(parent: HTMLElement, o: TextChipOptions): Place {
  let value = o.value;
  const set = (next: string): void => {
    value = next;
    o.onChange(next);
  };
  const chips = (p: InnerPlace): void => {
    const open = (): void => {
      if (o.sheet && isTouch(p.box)) inSheet(p, o.field, fields);
      else p.open();
    };
    if (value === "") {
      addChip(p.adds, addText(o.field), open);
      return;
    }
    valueChip(p.box, o.label?.(value) ?? value, {
      title: `${o.field}: ${value}`,
      edit: open,
      remove: () => {
        set("");
        p.close();
      },
    });
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    const typed = (text: string): void => {
      set(o.read?.(text) ?? text.trim());
    };
    const { items } = o;
    const input = items
      ? suggestInput(el, { value, label: o.field, items, onInput: typed, onChoose: close })
      : createEl(el, "input", {
          type: "text",
          value,
          placeholder: o.field,
          attr: { "aria-label": o.field },
        });
    if (!items)
      input.addEventListener("input", () => {
        typed(input.value);
      });
    onDone(input, close);
    take(input);
  };
  return inPlace(
    parent,
    o.cls,
    chips,
    (p): undefined => {
      fields(p.box, () => {
        p.close();
      });
      return undefined;
    },
    o.adds,
  );
}

interface NoteFieldOptions {
  /** The text, a comment a line. */
  readonly value: string;
  readonly field: string;
  onChange(value: string): void;
}

/** The most lines a note's field shows before it scrolls. */
const NOTE_LINES = 10;

/**
 * A field to type comments in, a line each, which grows with them from `least` lines. Enter starts
 * a line; Escape, or Enter with Ctrl or ⌘, ends it.
 */
export function noteInput(
  parent: HTMLElement,
  o: NoteFieldOptions,
  least: number,
  close: () => void,
): HTMLTextAreaElement {
  const text = createEl(parent, "textarea", {
    cls: "hueke-form-note-text",
    placeholder: o.field,
    attr: { "aria-label": o.field },
  });
  text.value = o.value;
  const win = text.ownerDocument.defaultView;
  // The styles make it as high as its text, the lines that wrap too (`field-sizing`); an iPhone
  // and older browsers do not know that: there its height is set.
  const measured = win && "CSS" in win ? !win.CSS.supports("field-sizing", "content") : false;
  const grow = (): void => {
    text.rows = Math.min(NOTE_LINES, Math.max(least, text.value.split("\n").length));
    if (!measured) return;
    // Without a height of its own it has the styles' (`auto`), and its text can be measured.
    text.style.removeProperty("height");
    // Not drawn yet, it has no height.
    if (text.scrollHeight > 0) {
      const frame = text.offsetHeight - text.clientHeight;
      text.style.height = `${String(text.scrollHeight + frame)}px`;
    }
  };
  grow();
  if (win && measured) {
    // Where its lines wrap depends on its width, known once it is drawn, and as a phone turns.
    let width = text.clientWidth;
    new win.ResizeObserver(() => {
      if (text.clientWidth === width) return;
      width = text.clientWidth;
      grow();
    }).observe(text);
  }
  /** As the ledger writes them, with their `;`, or without. */
  const comments = (): string =>
    text.value
      .split("\n")
      .map((line) => line.replace(/^\s*[;；]\s?/, ""))
      .join("\n")
      .trimEnd();
  text.addEventListener("input", () => {
    grow();
    o.onChange(comments());
  });
  text.addEventListener("change", () => {
    text.value = comments();
    grow();
  });
  text.addEventListener("keydown", (e) => {
    const ends = e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey));
    if (!ends || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  return text;
}

/**
 * A chip's field in a sheet, as a touch screen has it: above the keyboard, which covers where the
 * chip is. `fill` draws it, given what closes the sheet and brings the chip back.
 */
export function inSheet(
  p: InnerPlace,
  label: string,
  fill: (el: HTMLElement, close: () => void) => void,
): void {
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    sheet.remove();
    p.close();
  };
  const sheet = bottomSheet(p.box, { label, onClose: close, onGone: close });
  sheet.el.classList.add("hueke-sheet-field");
  // The focus goes into the sheet, not left on the chip behind it.
  sheet.el.tabIndex = -1;
  sheet.el.focus({ preventScroll: true });
  fill(createDiv(sheet.el, { cls: "hueke-sheet-fields" }), close);
  const done = button(sheet.el, t("form.done"), close);
  done.classList.add("mod-cta");
  keepFocus(done);
}

interface ClockOptions {
  readonly clock: string;
  /** The zone written; empty for the ledger's. */
  readonly zone: string;
  /** The ledger's zone, shown while none is written. */
  readonly usual: string;
  readonly field: string;
  /** The zone to write with the time now, where it is not the ledger's. */
  zoneNow(): string;
  zones(): readonly PickerItem[];
  /** The zone a text stands for, such as `Asia/Tokyo` for `Tokyo`; the text itself if none. */
  readZone(text: string): string;
  /** Gets the time as the ledger writes it, `09:30`, as it is typed, and the zone. */
  onChange(clock: string, zone: string): void;
}

/** How long the wheel stands still before the form follows it, in milliseconds. */
const WHEEL_PAUSE = 150;

/** A zone by its short name, small and faint after a time; fainter while it is only the ledger's. */
export function zoneInto(el: HTMLElement, zone: string, usual: string): void {
  const shown = zone === "" ? usual : zone;
  createSpan(el, {
    cls: `hueke-unit hueke-form-zone-name${zone === "" ? " is-usual" : ""}`,
    text: zoneName(shown),
    attr: { title: shown },
  });
}

/**
 * The fields of a time of day and its zone, side by side, and the wheel that turns the time: in a
 * sheet under the fields, else under the time while it has the focus. Returns the time's.
 */
export function clockInputs(el: HTMLElement, o: ClockOptions, close: () => void): HTMLInputElement {
  let { clock, zone } = o;
  const changed = (): void => {
    o.onChange(clock, zone);
  };
  const input = createEl(el, "input", {
    type: "text",
    cls: "hueke-form-clock-text",
    value: clock,
    placeholder: "09:30",
    attr: { "aria-label": o.field },
  });
  const zoned = suggestInput(el, {
    value: zone === "" ? o.usual : zone,
    label: t("options.timezone"),
    cls: "hueke-form-zone",
    listed: true,
    items: () => o.zones(),
    onInput: (text) => {
      const read = o.readZone(text.trim());
      zone = read === o.usual ? "" : read;
      changed();
    },
    onChoose: close,
  });
  const drop = createDiv(el, { cls: "hueke-clock-drop" });
  // A press on the wheel keeps the focus in the text, so the field stays.
  keepFocus(drop);
  // While it turns only the text follows, so it turns freely; the form does once it stands.
  let turning: number | undefined;
  const wheel = clockWheel(drop, clock === "" ? clockNow() : clock, (turned) => {
    input.value = turned;
    clock = turned;
    window.clearTimeout(turning);
    turning = window.setTimeout(changed, WHEEL_PAUSE);
  });
  // In a sheet it gives way only to the zones, which are listed where it is.
  const sheet = el.closest(".hueke-sheet") !== null;
  drop.hidden = !sheet;
  const show = (shown: boolean) => () => {
    drop.hidden = !shown;
    // Not drawn, it could not be turned to the time.
    if (shown) wheel.set(clock === "" ? clockNow() : clock);
  };
  (sheet ? zoned : input).addEventListener("focus", show(!sheet));
  (sheet ? zoned : input).addEventListener("blur", show(sheet));
  input.addEventListener("input", () => {
    clock = readClock(input.value);
    changed();
  });
  onTyping(input, () => {
    wheel.set(clock);
  });
  onDone(input, close);
  onDone(zoned, close);
  return input;
}

/**
 * A time of day and its zone as one chip, `09:30 Tokyo`, side by side while typed; on a touch
 * screen in a sheet, whose keyboard comes only to type. Asked for, it starts from now.
 */
export function clockChip(parent: HTMLElement, o: ClockOptions): Place {
  let { clock, zone } = o;
  const set = (nextClock: string, nextZone: string): void => {
    clock = nextClock;
    zone = nextZone;
    o.onChange(clock, zone);
  };
  const fields = (el: HTMLElement, close: () => void): HTMLInputElement => {
    if (clock === "" && zone === "") set(clockNow(), o.zoneNow());
    return clockInputs(el, { ...o, clock, zone, onChange: set }, close);
  };
  const chips = (p: InnerPlace): void => {
    const open = (): void => {
      if (isTouch(p.box)) inSheet(p, o.field, fields);
      else p.open();
    };
    if (clock === "" && zone === "") {
      zoneInto(addChip(p.box, addText(o.field), open), zone, o.usual);
      return;
    }
    valueChip(p.box, clock, {
      title: `${o.field}: ${clock} ${zone === "" ? o.usual : zone}`,
      draw: (el) => {
        if (clock !== "") el.append(`${clock} `);
        zoneInto(el, zone, o.usual);
      },
      edit: open,
      remove: () => {
        set("", "");
        p.close();
      },
    });
  };
  const field = (p: InnerPlace): undefined => {
    take(
      fields(createDiv(p.box, { cls: "hueke-form-clock-field" }), () => {
        p.close();
      }),
    );
    return undefined;
  };
  return inPlace(parent, "hueke-form-clock", chips, field);
}

interface MetaChipOptions {
  readonly key: string;
  readonly value: string;
  /** The keys the ledger uses, and the values it gives one. */
  keys(): readonly PickerItem[];
  values(key: string): readonly PickerItem[];
  /** The name a key is shown by. */
  name(key: string): string;
  /** Whether only the values listed for a key will do. */
  listed(key: string): boolean;
  onChange(key: string, value: string): void;
}

/**
 * Metadata: its key and its value as one chip, `key: value`, and side by side while typed. Without
 * either there is no chip: what adds one opens its field at once.
 */
export function metaChip(parent: HTMLElement, o: MetaChipOptions): Place {
  let { key, value } = o;
  const set = (nextKey: string, nextValue: string): void => {
    key = nextKey;
    value = nextValue;
    o.onChange(key, value);
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    // Kept while the field is there: every file of a large vault is much to list at each letter.
    let offered: { key: string; items: readonly PickerItem[] } | undefined;
    const values = (): readonly PickerItem[] => {
      if (offered?.key !== key) offered = { key, items: o.values(key) };
      return offered.items;
    };
    const typed = (): void => {
      set(halfWidth(name.value), text.value.trim());
    };
    const name = suggestInput(el, {
      value: key,
      label: t("form.meta.key"),
      cls: "hueke-form-meta-key",
      items: () => o.keys(),
      onInput: typed,
      onChoose: () => {
        take(text);
      },
    });
    const label = t("form.meta.value");
    const cls = "hueke-form-meta-value";
    // Written over several lines, it is typed over several.
    const lines = value.includes("\n");
    const text = lines
      ? createEl(el, "textarea", { cls, placeholder: label, attr: { "aria-label": label } })
      : suggestInput(el, {
          value,
          label,
          cls,
          // The key may change while this is there.
          get listed() {
            return o.listed(key);
          },
          items: values,
          onInput: typed,
          onChoose: close,
        });
    if (lines) {
      text.value = value;
      text.addEventListener("input", typed);
    }
    name.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      // Before what closes the field.
      e.stopImmediatePropagation();
      take(text);
    });
    onDone(name, close);
    // Over several lines, Enter starts another.
    onDone(text, close, lines ? ["Escape"] : undefined);
    take(key === "" ? name : text);
  };
  const chips = (p: InnerPlace): void => {
    if (key === "" && value === "") return;
    valueChip(p.box, `${o.name(key)}: ${value}`, {
      title: `${key}: ${value}`,
      edit: () => {
        place.open();
      },
      remove: () => {
        set("", "");
        p.close();
      },
    });
  };
  const inner = inPlace(parent, "hueke-form-meta", chips, (p): undefined => {
    fields(p.box, () => {
      p.close();
    });
    return undefined;
  });
  const place: Place = {
    box: inner.box,
    open() {
      if (isTouch(inner.box)) inSheet(inner, t("form.meta"), fields);
      else inner.open();
    },
  };
  return place;
}

interface AmountInputsOptions {
  readonly number: string;
  readonly commodity: string;
  /** The commodity of a number typed without one. */
  readonly usual: string;
  /** What the number is. */
  readonly label: string;
  /** Shown while there is no number; what it is by default. */
  readonly placeholder?: string;
  commodities(): readonly PickerItem[];
  onChange(number: string, commodity: string): void;
}

/** The fields of an amount, its number and its commodity side by side, with the focus. */
function amountInputs(el: HTMLElement, o: AmountInputsOptions, close: () => void): void {
  let { number, commodity } = o;
  /** The commodity of a number typed without one: its own field's, as it was last. */
  let own = commodity === "" ? o.usual : commodity;
  const changed = (): void => {
    o.onChange(number, commodity);
  };
  // No decimal keypad: an iPhone's has no minus.
  const amount = createEl(el, "input", {
    type: "text",
    cls: "hueke-form-number",
    value: number,
    placeholder: o.placeholder ?? o.label,
    attr: { "aria-label": o.label },
  });
  const colored = (): void => {
    amount.classList.toggle("hueke-negative", amount.value.trim().startsWith("-"));
  };
  colored();
  const unit = suggestInput(el, {
    value: commodity,
    label: t("commodity.title"),
    cls: "hueke-form-commodity",
    items: () => o.commodities(),
    onInput: (text) => {
      own = commodity = halfWidth(text);
      changed();
    },
    onChoose: () => {
      if (number === "") take(amount);
      else close();
    },
  });
  amount.addEventListener("input", () => {
    const typed = typedAmount(amount.value);
    number = typed.number;
    commodity = typed.commodity ?? own;
    unit.value = commodity;
    colored();
    changed();
  });
  for (const e of [amount, unit]) onDone(e, close);
  take(amount);
}

/** An amount Core fills in where none is typed, as a card shows it. */
export interface FilledAmount {
  readonly value: string;
  readonly commodity: string;
  readonly negative: boolean;
}

export interface AmountPlace extends Place {
  /** Shows what Core fills in while there is no amount, in place of asking for one. */
  fill(amount: FilledAmount | undefined): void;
}

interface AmountChipOptions {
  readonly number: string;
  readonly commodity: string;
  /** The ledger's commodities, listed while the commodity is typed. */
  commodities(): readonly PickerItem[];
  /** The commodity of a number typed without one, where `commodity` is none, as for `NT$180`. */
  readonly usual?: string;
  /** On a touch screen it is typed in a sheet with this title, above the keyboard. */
  readonly sheet?: string;
  onChange(number: string, commodity: string): void;
}

/** An amount: its number and its commodity as one chip, and side by side while typed. */
export function amountChip(parent: HTMLElement, o: AmountChipOptions): AmountPlace {
  let { number, commodity } = o;
  /** The commodity where none is typed with the number: its own field's, as it was last. */
  let own = commodity === "" ? (o.usual ?? "") : commodity;
  let filled: FilledAmount | undefined;
  /** Whether it is being typed, here or in a sheet. */
  let typing = false;
  const changed = (): void => {
    o.onChange(number, commodity);
  };
  /** The amount as a card writes it: red below zero, its commodity small and faint. */
  const draw = (el: HTMLElement, value: string, unit: string, negative: boolean): void => {
    el.classList.toggle("hueke-negative", negative);
    amountInto(el, `${value} ${unit}`.trim());
  };
  const chips = (p: InnerPlace): void => {
    typing = false;
    const open = (): void => {
      place.open();
    };
    if (number !== "") {
      valueChip(p.box, `${number} ${commodity}`.trim(), {
        draw: (el) => {
          draw(el, number, commodity, number.startsWith("-"));
        },
        edit: open,
        remove: () => {
          number = "";
          changed();
          p.close();
        },
      });
      return;
    }
    const add = addChip(p.box, filled ? "" : addText(t("col.amount")), open);
    if (!filled) return;
    add.setAttribute("title", t("form.filledIn"));
    const text = createSpan(add, { cls: "hueke-chip-text hueke-form-filled" });
    draw(text, filled.value, filled.commodity, filled.negative);
    unremovable(add);
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    amountInputs(
      el,
      {
        number,
        commodity,
        usual: own,
        label: t("col.amount"),
        ...(number === "" && filled && { placeholder: filled.value }),
        commodities: () => o.commodities(),
        onChange: (nextNumber, nextCommodity) => {
          number = nextNumber;
          commodity = nextCommodity;
          if (commodity !== "") own = commodity;
          changed();
        },
      },
      close,
    );
  };
  const inner = inPlace(parent, "hueke-form-amount", chips, (p): undefined => {
    fields(p.box, () => {
      p.close();
    });
    return undefined;
  });
  const place: AmountPlace = {
    box: inner.box,
    open() {
      typing = true;
      if (o.sheet !== undefined && isTouch(inner.box)) inSheet(inner, o.sheet, fields);
      else inner.open();
    },
    fill(next) {
      const same = JSON.stringify(next) === JSON.stringify(filled);
      filled = next;
      // While typed, it is shown once the chip is back.
      if (!same && !typing && number === "") inner.close();
    },
  };
  return place;
}

/** A posting's price or cost: for each unit, or for the whole. */
export interface Rate {
  readonly kind: "unit" | "total";
  readonly number: string;
  readonly commodity: string;
}

interface RateChipOptions extends AddPlace {
  readonly what: "price" | "cost";
  readonly value: Rate;
  /** The commodity a new one starts with. */
  readonly usual: string;
  commodities(): readonly PickerItem[];
  onChange(value: Rate): void;
  /** Swaps it with the posting's amount, from a button beside it while it has a value. */
  readonly swap?: () => void;
}

/** A price or a cost as the ledger writes it, `@ 32.1 NTD`; typed with what it is for beside it. */
export function rateChip(parent: HTMLElement, o: RateChipOptions): Place {
  let { value } = o;
  const name = t(o.what === "price" ? "transaction.price" : "transaction.cost");
  const set = (next: Partial<Rate>): void => {
    value = { ...value, ...next };
    o.onChange(value);
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    const kinds = createDiv(el, { cls: "hueke-form-rate", attr: { "aria-label": name } });
    const drawKinds = (): void => {
      const focused = kinds.contains(kinds.ownerDocument.activeElement);
      clear(kinds);
      const tabs = (["unit", "total"] as const).map((k) => [k, t(`form.rate.${k}`)] as const);
      const strip = tabStrip(kinds, tabs, value.kind, (kind) => {
        set({ kind: kind === "total" ? "total" : "unit" });
        drawKinds();
      });
      if (focused) strip.querySelector<HTMLElement>(".is-active")?.focus();
    };
    drawKinds();
    // Pressed while the amount is typed, the focus and the keyboard stay with the amount.
    keepFocus(kinds);
    onDone(kinds, close, ["Escape"]);
    const commodity = value.commodity === "" && value.number === "" ? o.usual : value.commodity;
    amountInputs(
      el,
      {
        number: value.number,
        commodity,
        usual: o.usual,
        label: name,
        commodities: () => o.commodities(),
        onChange: (number, unit) => {
          set({ number, commodity: unit });
        },
      },
      close,
    );
  };
  const chips = (p: InnerPlace): void => {
    const open = (): void => {
      if (isTouch(p.box)) inSheet(p, name, fields);
      else p.open();
    };
    if (value.number === "") {
      addChip(p.adds, addText(name), open);
      return;
    }
    const [before, after] = RATE_MARKS[o.what][value.kind];
    valueChip(p.box, "", {
      cls: `hueke-rate-${o.what}`,
      title: `${name}: ${t(`form.rate.${value.kind}`)}`,
      draw: (el) => {
        // Its marks in the editor's color of them.
        createSpan(el, { cls: "hueke-rate-mark", text: before });
        amountInto(createSpan(el), `${value.number} ${value.commodity}`.trim());
        if (after !== "") createSpan(el, { cls: "hueke-rate-mark", text: after });
      },
      edit: open,
      remove: () => {
        set({ number: "" });
        p.close();
      },
    });
    const { swap } = o;
    if (swap)
      iconButton(
        p.box,
        "arrow-left-right",
        t("form.rate.swap"),
        () => {
          swap();
        },
        "hueke-rate-swap",
      );
  };
  return inPlace(
    parent,
    "hueke-form-amount",
    chips,
    (p): undefined => {
      fields(p.box, () => {
        p.close();
      });
      return undefined;
    },
    o.adds,
  );
}

interface LineChipOptions {
  readonly value: LineParts;
  /** The names the ledger uses. */
  names(): readonly PickerItem[];
  /** The total that follows from the quantity and the unit price, where none is written. */
  derived?(value: LineParts): FilledAmount | undefined;
  onChange(value: LineParts): void;
}

/** The columns of the postings while a breakdown line is typed: as they were before. */
const HELD_COLUMNS = "--hueke-held-columns";

/**
 * A breakdown line, `Tea  3 cups × 40 NTD = 120 NTD`, typed in its parts; Enter goes from one to
 * the next. Shown as two chips, which a form can set in its columns: the name, with the quantity
 * and unit price, and the total, as written or worked out. Without any there is no chip: what adds
 * one opens its fields at once.
 */
export function lineChip(parent: HTMLElement, o: LineChipOptions): Place {
  let { value } = o;
  const set = (next: Partial<LineParts>): void => {
    value = { ...value, ...next };
    o.onChange(value);
  };
  const fields = (el: HTMLElement, close: () => void): void => {
    const texts: HTMLInputElement[] = [];
    const next = (from: number): void => {
      const to = texts[from + 1];
      if (to) take(to);
      else close();
    };
    texts.push(
      suggestInput(el, {
        value: value.name,
        label: t("transaction.breakdown.name"),
        cls: "hueke-form-line-name",
        items: () => o.names(),
        onInput: (text) => {
          set({ name: text.trim() });
        },
        onChoose: () => {
          next(0);
        },
      }),
    );
    const part = (key: "quantity" | "price" | "total", label: string): void => {
      const input = createEl(el, "input", {
        type: "text",
        cls: "hueke-form-line-part",
        value: value[key],
        placeholder: label,
        attr: { "aria-label": label },
      });
      input.addEventListener("input", () => {
        set({ [key]: halfWidth(input.value) });
      });
      texts.push(input);
    };
    part("quantity", t("transaction.breakdown.quantity"));
    part("price", t("transaction.breakdown.unitPrice"));
    part("total", t("transaction.breakdown.total"));
    texts.forEach((text, i) => {
      onDone(text, () => {
        next(i);
      }, ["Enter"]);
      onDone(text, close, ["Escape"]);
    });
    const [first] = texts;
    if (first) take(first);
  };
  /** The postings, their columns held as they are while the line is typed across them. */
  let held: HTMLElement | undefined;
  const open = (): void => {
    if (isTouch(inner.box)) {
      inSheet(inner, t("transaction.breakdown"), fields);
      return;
    }
    held = inner.box.closest<HTMLElement>(".hueke-form-postings") ?? undefined;
    const view = held?.ownerDocument.defaultView;
    if (held && view) {
      held.style.setProperty(HELD_COLUMNS, view.getComputedStyle(held).gridTemplateColumns);
      held.classList.add("is-held");
    }
    inner.open();
  };
  const inner = inPlace(
    parent,
    "hueke-form-line",
    (p) => {
      held?.classList.remove("is-held");
      held = undefined;
      const { name, quantity, price, total } = value;
      if ([name, quantity, price, total].every((x) => x === "")) return;
      valueChip(p.box, name, {
        draw: (el) => {
          el.append(name);
          const rate = `${quantity}${price === "" ? "" : ` × ${price}`}`;
          if (rate !== "") amountInto(createSpan(el, { cls: "hueke-form-line-figure" }), rate);
        },
        edit: open,
        remove: () => {
          set({ name: "", quantity: "", price: "", total: "" });
          p.close();
        },
      });
      const derived = total === "" ? o.derived?.(value) : undefined;
      if (total === "" && !derived) return;
      const sum = valueChip(p.box, total, {
        cls: "hueke-form-line-sum",
        draw: (el) => {
          if (derived) {
            el.classList.add("hueke-form-filled");
            el.classList.toggle("hueke-negative", derived.negative);
            amountInto(el, `${derived.value} ${derived.commodity}`.trim());
          } else {
            el.classList.toggle("hueke-negative", total.startsWith("-"));
            amountInto(el, total);
          }
        },
        edit: open,
      });
      if (derived) sum.setAttribute("title", t("transaction.breakdown.derived"));
      unremovable(sum);
    },
    (p): undefined => {
      fields(p.box, () => {
        p.close();
      });
      return undefined;
    },
  );
  return { box: inner.box, open };
}

interface FlagChipOptions extends AddPlace {
  readonly value: boolean;
  readonly text: string;
  /** Draws its icon before its name. */
  lead(el: HTMLElement): void;
  onChange(value: boolean): void;
}

/** Something that is so or not, such as a posting cleared: a press on its dashed chip sets it. */
export function flagChip(parent: HTMLElement, o: FlagChipOptions): void {
  const box = createDiv(parent, { cls: "hueke-chip-field hueke-form-flag" });
  const adds = o.adds ?? box;
  const draw = (on: boolean): void => {
    for (const x of [box, adds]) clear(x);
    const set = (next: boolean): void => {
      o.onChange(next);
      draw(next);
    };
    if (!on) {
      addChip(adds, addText(o.text), () => {
        set(true);
      });
      return;
    }
    valueChip(box, o.text, {
      draw: (el) => {
        o.lead(el);
        el.append(o.text);
      },
      remove: () => {
        set(false);
      },
    });
  };
  draw(o.value);
}

interface SettingChipOptions {
  readonly field: string;
  readonly items: readonly PickerItem[];
  readonly value: string;
  onChange(value: string): void;
}

/** One value that is always set, chosen from a search list, such as a ledger's time zone. */
export function settingChip(parent: HTMLElement, o: SettingChipOptions): void {
  chipField(parent, {
    items: o.items,
    selected: [o.value],
    add: addText(o.field),
    single: true,
    fixed: true,
    arrow: true,
    create: false,
    sheet: o.field,
    onChange: ([value]) => {
      if (value !== undefined) o.onChange(value);
    },
  });
}

interface MenuChipOptions<T extends string> {
  /** The choices, the first the one there is without choosing, such as none. */
  readonly choices: readonly {
    readonly value: T;
    readonly title: string;
    readonly icon?: string;
    /** Draws its icon before its title on the chip, such as a status's, in its color. */
    readonly lead?: (el: HTMLElement) => void;
  }[];
  readonly value: T;
  readonly field: string;
  /** One is always chosen, the first at least, such as not cleared: there is ▾ in place of ×. */
  readonly always?: boolean;
  onChange(value: T): void;
}

/** One of a few values, chosen from the platform's menu, such as a transaction's status. */
export function menuChip<T extends string>(
  parent: HTMLElement,
  host: Host,
  o: MenuChipOptions<T>,
): void {
  const box = createDiv(parent, { cls: "hueke-chip-field" });
  let value = o.value;
  const set = (next: T): void => {
    value = next;
    o.onChange(next);
    // The focus stays on the chip, which is drawn anew; the menu may have left it nowhere.
    const { activeElement, body } = box.ownerDocument;
    const focused = activeElement === body || box.contains(activeElement);
    draw();
    if (focused) box.querySelector<HTMLElement>(".hueke-chip-edit")?.focus();
  };
  const ask = (): void => {
    host.showMenu(
      o.choices.map((choice) => ({
        title: choice.title,
        ...(choice.icon !== undefined && { icon: choice.icon }),
        checked: choice.value === value,
        onClick: () => {
          if (choice.value !== value) set(choice.value);
        },
      })),
      box.querySelector<HTMLElement>(".hueke-chip") ?? box,
    );
  };
  const draw = (): void => {
    clear(box);
    const [none] = o.choices;
    const now = o.choices.find((choice) => choice.value === value);
    if (now === undefined || (now === none && !o.always)) {
      addChip(box, addText(o.field), ask);
      return;
    }
    const { lead } = now;
    valueChip(box, now.title, {
      ...(lead && {
        draw: (el: HTMLElement) => {
          lead(el);
          el.append(now.title);
        },
      }),
      title: `${o.field}: ${now.title}`,
      edit: ask,
      ...(o.always && { arrow: true }),
      ...(none &&
        !o.always && {
          remove: () => {
            set(none.value);
          },
        }),
    });
  };
  draw();
}

/** A field with its name before a chip of one of a few values, such as how a report is shown. */
export function menuField<T extends string>(
  parent: HTMLElement,
  host: Host,
  o: Omit<MenuChipOptions<T>, "always">,
): void {
  const field = createDiv(parent, {
    cls: "hueke-field",
    attr: { role: "group", "aria-label": o.field },
  });
  createSpan(field, { text: o.field });
  menuChip(field, host, { ...o, always: true });
}
