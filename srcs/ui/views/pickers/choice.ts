// A choice picker shows the values chosen as chips and opens a list under itself to choose
// more: flat, as entities and commodities, or a tree, as accounts, where choosing an account
// covers the accounts under it. Its search is a box at the top of the list, or, inline, the
// text typed right after the chips. It can offer what is typed as a new value, and open at once,
// such as when a chip asks for it.

import { t } from "../../../i18n";
import { activatable, clear, createDiv, createEl, createSpan } from "../../dom";
import { icon } from "../../icons";
import { twisty } from "../tree";
import { matches, type PickerItem, rowText, onTyping } from "./items";
import { closeOnOutside, fitBelow } from "./floating";
import { drawInSteps } from "../steps";

export interface ChoiceOptions {
  readonly items: readonly PickerItem[];
  readonly selected: readonly string[];
  /** The text shown while nothing is chosen. */
  readonly placeholder: string;
  /** Choosing an item covers the items under it, as an account covers its sub-accounts. */
  readonly nested?: boolean;
  /** One value at most: choosing one replaces the last and closes the list. */
  readonly single?: boolean;
  /** The search is typed in the field itself, after the chips, instead of atop the list. */
  readonly inline?: boolean;
  /** How a value chosen that is not among the items is written, such as one kept from a link. */
  readonly label?: (id: string) => string;
  /** What is typed, when no item has it, is offered first as a new value. */
  readonly create?: boolean;
  /** The value a new text stands for, such as `trip` for `#trip`; the text by default. */
  readonly read?: (text: string) => string;
  /** Why a text cannot be a new value, which is told in place of offering it. */
  readonly problem?: (value: string) => string | undefined;
  /** In a sheet of its own, which closes it: leaving the text or a press elsewhere does not. */
  readonly sheet?: boolean;
  /** Opens the list at once, with the focus in its search. */
  readonly open?: boolean;
  onChange(selected: readonly string[]): void;
  /** Runs when the list closes. */
  onClose?(): void;
}

/** Levels of a tree open at first: the top level, showing the items right under it. */
const OPEN_DEPTH = 1;
/** How many top-level items the list draws at a time: a ledger can have thousands of entities. */
const ROWS_PER_STEP = 100;

export function choicePicker(parent: HTMLElement, o: ChoiceOptions): HTMLElement {
  const inline = o.inline === true;
  let selected = [...o.selected];
  let query = "";
  let open = false;
  /** Items opened or closed by the user, against the levels open at first. */
  const toggled = new Set<string>();
  const byId = new Map<string, PickerItem>();
  const parentOf = new Map<string, string>();
  const index = (items: readonly PickerItem[], above?: string): void => {
    for (const item of items) {
      byId.set(item.id, item);
      if (above !== undefined) parentOf.set(item.id, above);
      index(item.children ?? [], item.id);
    }
  };
  index(o.items);
  const ancestors = (id: string): string[] => {
    const out: string[] = [];
    for (let p = parentOf.get(id); p !== undefined; p = parentOf.get(p)) out.push(p);
    return out;
  };
  /** The chosen item above an item, which covers it. */
  const coveredBy = (id: string): string | undefined =>
    o.nested ? ancestors(id).find((a) => selected.includes(a)) : undefined;

  const picker = createDiv(parent, { cls: `hueke-picker${inline ? " is-inline" : ""}` });
  const field = createDiv(picker, { cls: "hueke-picker-field" });
  const chips = createSpan(field, { cls: "hueke-chips hueke-picker-chips" });
  const drop = createDiv(picker, { cls: "hueke-picker-drop" });
  drop.hidden = true;
  const search = inline
    ? createEl(field, "input", { type: "text", cls: "hueke-picker-input" })
    : createEl(createDiv(drop, { cls: "search-input-container" }), "input", {
        type: "search",
        placeholder: t("picker.search"),
      });
  const chevron = createSpan(field, { cls: "hueke-picker-chevron" });
  const listEl = createDiv(drop, { cls: "hueke-picker-list" });

  /** Drops a search waiting for typing to pause; set once the search box is ready. */
  let stopTyping = (): void => {};
  /** Top-level items drawn, kept while the list is drawn again for the same search. */
  let shown = 0;
  let shownFor = "";
  let stopOutside: (() => void) | undefined;
  const setOpen = (value: boolean, focus = true): void => {
    // A search still waiting must not open the list again after it was closed.
    if (!value) stopTyping();
    // Opened again, the list starts with one step.
    if (!value) shown = 0;
    // The list floats over the page: a press elsewhere closes it.
    stopOutside?.();
    stopOutside =
      value && !o.sheet
        ? closeOnOutside(picker, () => {
            setOpen(false);
          })
        : undefined;
    const was = open;
    open = value;
    drop.hidden = !open;
    field.setAttribute("aria-expanded", String(open));
    clear(chevron);
    icon(chevron, open ? "chevron-up" : "chevron-down");
    if (!open) {
      if (was) o.onClose?.();
      return;
    }
    // In a sheet nothing scrolls for it: what is behind the sheet stays still.
    if (focus) search.focus({ preventScroll: o.sheet === true });
    drawList();
    if (!o.sheet) fitBelow(drop);
  };
  const change = (next: string[]): void => {
    selected = next;
    o.onChange(selected);
    if (o.single) setOpen(false);
    drawChips();
    if (open) drawList();
  };
  const choose = (id: string): void => {
    // Inline, what was typed found the item: it is cleared for the next one.
    if (inline && search.value !== "") {
      search.value = "";
      query = "";
    }
    // One value: choosing sets it; the chip's × clears it.
    if (o.single) change([id]);
    else if (coveredBy(id) !== undefined) return;
    else if (selected.includes(id)) change(selected.filter((s) => s !== id));
    // A chosen item covers those under it: they need not be chosen too.
    else change([...selected.filter((s) => !(o.nested && ancestors(s).includes(id))), id]);
    if (inline) search.focus();
    // Drawn again, the list lost the row that had the focus: back to it.
    else if (open)
      [...listEl.querySelectorAll<HTMLElement>(".hueke-picker-row")]
        .find((r) => r.dataset.id === id)
        ?.focus();
  };

  const drawChips = (): void => {
    clear(chips);
    if (inline) search.placeholder = selected.length === 0 ? o.placeholder : "";
    else if (selected.length === 0)
      createSpan(chips, { cls: "hueke-picker-placeholder", text: o.placeholder });
    for (const id of selected) {
      const item = byId.get(id);
      const chip = createSpan(chips, {
        cls: "hueke-chip hueke-filter-chip",
        attr: { title: item?.title ?? o.label?.(id) ?? id },
      });
      createSpan(chip, { cls: "hueke-chip-text", text: item?.label ?? o.label?.(id) ?? id });
      const remove = createSpan(chip, {
        cls: "hueke-chip-remove",
        text: "×",
        attr: { "aria-label": t("filter.remove") },
      });
      // The field opens the list on a click or a key; removing a value does not, and the focus
      // stays where it was, as the × is drawn again.
      remove.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
      });
      remove.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      });
      activatable(
        remove,
        () => {
          change(selected.filter((s) => s !== id));
          if (inline) search.focus();
        },
        "button",
      );
    }
  };

  /** Whether an item has the search in it, as typed or as the value it stands for. */
  const found = (item: PickerItem): boolean => {
    const value = o.read?.(query) ?? query;
    return matches(item, query) || (value !== "" && matches(item, value));
  };
  /** The items a search keeps: matches with all under them, and what leads to them. */
  const kept = (items: readonly PickerItem[]): PickerItem[] => {
    if (query.trim() === "") return [...items];
    const keep = (i: PickerItem): PickerItem | undefined => {
      if (found(i)) return i;
      const children = (i.children ?? []).flatMap((c) => keep(c) ?? []);
      return children.length === 0 ? undefined : { ...i, children };
    };
    return items.flatMap((i) => keep(i) ?? []);
  };
  /** The first item a search finds, which Enter chooses; not a parent only leading to one. */
  let first: string | undefined;
  const drawList = (): void => {
    clear(listEl);
    first = undefined;
    const items = kept(o.items);
    // A new value: what is typed, when no item is it, first in the list.
    const written = query.trim();
    const typed = o.read?.(written) ?? written;
    const isNew = o.create && typed !== "" && !byId.has(typed) && !selected.includes(typed);
    const problem = isNew ? o.problem?.(typed) : undefined;
    if (problem !== undefined)
      createDiv(listEl, { cls: "hueke-picker-problem", attr: { role: "alert" }, text: problem });
    else if (isNew) {
      const r = createDiv(listEl, {
        cls: "hueke-picker-row hueke-picker-new",
        attr: { tabindex: "0", "data-id": typed },
      });
      if (inline)
        r.addEventListener("mousedown", (e) => {
          e.preventDefault();
        });
      icon(createSpan(r, { cls: "hueke-picker-twisty" }), "plus");
      createSpan(r, { text: t("picker.new", { value: typed }) });
      activatable(
        r,
        () => {
          choose(typed);
        },
        "button",
      );
      // Enter takes an item the search found before a new value.
      if (items.length === 0) {
        first = typed;
        return;
      }
    }
    if (items.length === 0) {
      if (problem !== undefined) return;
      createDiv(listEl, { cls: "hueke-empty", text: t("picker.none") });
      return;
    }
    const searching = query.trim() !== "";
    if (query !== shownFor) {
      shown = 0;
      shownFor = query;
    }
    const rows = createDiv(listEl, { cls: "hueke-picker-rows" });
    const row = (item: PickerItem, depth: number): void => {
      const children = item.children ?? [];
      const isOpen = searching || depth <= OPEN_DEPTH !== toggled.has(item.id);
      const cover = coveredBy(item.id);
      const on = selected.includes(item.id) || cover !== undefined;
      if (first === undefined && cover === undefined && (!searching || found(item)))
        first = item.id;
      const r = createDiv(rows, {
        cls: `hueke-picker-row${on ? " is-selected" : ""}${cover !== undefined ? " is-covered" : ""}`,
        attr: {
          role: o.single ? "option" : "checkbox",
          "aria-checked": String(on),
          tabindex: "0",
          title: cover === undefined ? (item.title ?? item.id) : cover,
          "data-id": item.id,
        },
      });
      r.style.paddingInlineStart = `${String((depth - 1) * 1.2 + 0.2)}em`;
      // Inline, a click keeps the focus in the text, so typing goes on.
      if (inline)
        r.addEventListener("mousedown", (e) => {
          e.preventDefault();
        });
      const arrow = createSpan(r, { cls: "hueke-picker-twisty" });
      if (children.length > 0) {
        twisty(arrow)(isOpen);
        arrow.addEventListener("click", (e) => {
          e.stopPropagation();
          if (searching) return;
          if (toggled.has(item.id)) toggled.delete(item.id);
          else toggled.add(item.id);
          drawList();
        });
      }
      rowText(r, item);
      // A chosen row, or one its chosen parent covers, has a check at its end; no checkboxes.
      if (on) icon(createSpan(r, { cls: "hueke-picker-check" }), "check");
      activatable(
        r,
        () => {
          choose(item.id);
        },
        "button",
      );
      if (isOpen) for (const c of children) row(c, depth + 1);
    };
    // Drawn a step at a time, the next as the list is scrolled near its end.
    drawInSteps(
      rows,
      items,
      (item) => {
        row(item, 1);
      },
      {
        shown,
        onShown: (count) => {
          shown = count;
        },
        step: ROWS_PER_STEP,
        more: (left) => t("list.more", { count: left }),
        scroller: listEl,
      },
    );
    // Inline, the button keeps the focus in the text, as the rows do.
    if (inline)
      listEl.querySelector(".hueke-step-more")?.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
  };

  if (inline) {
    // The field is a text box: a click goes to the text and opens the list; the chevron toggles.
    // A press outside the text keeps the focus in it, so the list does not close on the way.
    field.addEventListener("mousedown", (e) => {
      if (e.target !== search && search === picker.ownerDocument.activeElement) e.preventDefault();
    });
    field.addEventListener("click", (e) => {
      if (e.target instanceof Node && chevron.contains(e.target)) setOpen(!open, true);
      else if (!open) setOpen(true);
      else search.focus();
    });
    search.addEventListener("focus", () => {
      if (!open) setOpen(true, false);
    });
    // Leaving the picker closes the list.
    if (!o.sheet)
      picker.addEventListener("focusout", (e) => {
        if (!(e.relatedTarget instanceof Node && picker.contains(e.relatedTarget))) setOpen(false);
      });
  } else {
    // Tabbing to another control closes the list; a press elsewhere does through closeOnOutside.
    picker.addEventListener("focusout", (e) => {
      if (open && e.relatedTarget instanceof Node && !picker.contains(e.relatedTarget))
        setOpen(false);
    });
    activatable(
      field,
      () => {
        setOpen(!open);
      },
      "button",
    );
  }
  field.setAttribute("aria-haspopup", "listbox");
  stopTyping = onTyping(search, () => {
    query = search.value;
    if (open) drawList();
    else if (picker.contains(picker.ownerDocument.activeElement)) setOpen(true, false);
  });
  search.addEventListener("keydown", (e) => {
    // Keys that compose text in an input method are the method's.
    if (e.isComposing) return;
    // Enter with text chooses the first match; with none it is left to the panel, to apply.
    if (e.key === "Enter" && search.value.trim() !== "") {
      e.preventDefault();
      e.stopPropagation();
      stopTyping();
      query = search.value;
      drawList();
      if (first !== undefined) choose(first);
    } else if (e.key === "Backspace" && inline && search.value === "" && selected.length > 0) {
      change(selected.slice(0, -1));
    } else if (e.key === "ArrowDown" && open) {
      e.preventDefault();
      listEl.querySelector<HTMLElement>(".hueke-picker-row")?.focus();
    }
  });
  // Escape anywhere in an open list closes the list, not the panel the picker is in.
  picker.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    e.stopPropagation();
    // The text gets the focus while the list is still open, so focusing it does not reopen it.
    if (inline) search.focus();
    setOpen(false);
    if (!inline) field.focus();
  });
  drawChips();
  icon(chevron, "chevron-down");
  if (o.open) setOpen(true);
  return picker;
}
