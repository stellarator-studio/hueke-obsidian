// A choice picker shows the values chosen as chips, with a list open under them to choose more:
// flat, as entities and commodities, or a tree, as accounts, where choosing an account covers the
// accounts under it. A tree shows its levels open in place, or one level at a time. Its search is
// the text typed right after the chips, which can also be offered as a new value.

import { t } from "../../../i18n";
import { activatable, clear, createDiv, createEl, createSpan } from "../../dom";
import { icon } from "../../icons";
import { twisty } from "../tree";
import { itemsUnder, matches, matchesName, type PickerItem, rowText, onTyping } from "./items";
import { closeOnOutside, openBelow } from "./floating";
import { drawInSteps } from "../steps";

/** The row under the list that adds an item there is none for, such as a new account. */
export interface NewItem {
  /** What the row says while nothing is typed. */
  readonly text: string;
  /**
   * Gets the name typed, put under the level open: `Assets:Cash` for `Cash`, or `Assets:` while
   * nothing is typed. The list is closed by then.
   */
  run(name: string): void;
}

export interface ChoiceOptions {
  readonly items: readonly PickerItem[];
  readonly selected: readonly string[];
  /** The text shown while nothing is chosen. */
  readonly placeholder: string;
  /** Choosing an item covers the items under it, as an account covers its sub-accounts. */
  readonly nested?: boolean;
  /**
   * A tree is gone through one level at a time, its IDs the labels on the way joined by ":", as
   * accounts' are: pressing an item with others under it opens its level, where it comes first, to
   * be chosen itself, and a search looks only under it. This is the name of the top, in the path
   * above the list that leads back.
   */
  readonly levels?: string;
  /** Adds an item there is none for in a way of its own, in place of `create`. */
  readonly newItem?: NewItem;
  /** One value at most: choosing one replaces the last and closes the list. */
  readonly single?: boolean;
  /** How a value chosen that is not among the items is written, such as one kept from a link. */
  readonly label?: (id: string) => string;
  /** What is typed, when no item has it, is offered first as a new value. */
  readonly create?: boolean;
  /** The value a new text stands for, such as `trip` for `#trip`; the text by default. */
  readonly read?: (text: string) => string;
  /** Why a text cannot be a new value, which is told in place of offering it. */
  readonly problem?: (value: string) => string | undefined;
  /** The items listed before anything is typed, where not all are. */
  readonly suggested?: readonly PickerItem[];
  /** The value there is now, marked in the list, where the field does not show it as chosen. */
  readonly now?: string;
  /**
   * The items of a tree opened, kept by the caller so it opens again as it was left; with it all
   * are closed at first.
   */
  readonly opened?: Set<string>;
  /**
   * The items are those within one, such as the accounts under an account: the search looks in
   * their own names, as every ID has the name of that one in it.
   */
  readonly within?: boolean;
  /**
   * In a box of its own, such as a sheet, which closes it: leaving the text or a press elsewhere
   * does not.
   */
  readonly boxed?: boolean;
  onChange(selected: readonly string[]): void;
  /** Runs when the list closes. */
  onClose?(): void;
}

/** Levels of a tree open at first: the top level, showing the items right under it. */
const OPEN_DEPTH = 1;
/** How many top-level items the list draws at a time: a ledger can have thousands of entities. */
const ROWS_PER_STEP = 100;

/** Draws the picker with its list open and the focus in its search. */
export function choicePicker(parent: HTMLElement, o: ChoiceOptions): HTMLElement {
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
  const levelAbove = (): string | undefined =>
    level === undefined ? undefined : parentOf.get(level);
  /** The chosen item above an item, which covers it. */
  const coveredBy = (id: string): string | undefined =>
    o.nested ? ancestors(id).find((a) => selected.includes(a)) : undefined;

  const picker = createDiv(parent, { cls: "hueke-picker" });
  const field = createDiv(picker, { cls: "hueke-picker-field" });
  const chips = createSpan(field, { cls: "hueke-chips hueke-picker-chips" });
  const drop = createDiv(picker, { cls: "hueke-picker-drop" });
  drop.hidden = true;
  const search = createEl(field, "input", { type: "text", cls: "hueke-picker-input" });
  const chevron = createSpan(field, { cls: "hueke-picker-chevron" });
  const pathEl = createDiv(drop, { cls: "hueke-picker-path" });
  pathEl.hidden = true;
  const listEl = createDiv(drop, { cls: "hueke-picker-list" });
  const newEl = createDiv(drop, { cls: "hueke-picker-foot" });
  newEl.hidden = true;
  /** The rows the arrow keys move between: the list's, then the one under it. */
  const allRows = (): HTMLElement[] => [...drop.querySelectorAll<HTMLElement>(".hueke-picker-row")];
  /** The item whose level is open; none at the top. */
  let level: string | undefined;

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
      value && !o.boxed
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
    if (focus) search.focus({ preventScroll: o.boxed === true });
    drawList();
    if (!o.boxed && !was) openBelow(drop);
  };
  const change = (next: string[]): void => {
    selected = next;
    o.onChange(selected);
    if (o.single) setOpen(false);
    drawChips();
    if (open) drawList();
  };
  const choose = (id: string): void => {
    // What was typed found the item: it is cleared for the next one.
    if (search.value !== "") {
      search.value = "";
      query = "";
    }
    // One value: choosing sets it; the chip's × clears it.
    if (o.single) change([id]);
    else if (coveredBy(id) !== undefined) return;
    else if (selected.includes(id)) change(selected.filter((s) => s !== id));
    // A chosen item covers those under it: they need not be chosen too.
    else change([...selected.filter((s) => !(o.nested && ancestors(s).includes(id))), id]);
    search.focus();
  };

  const drawChips = (): void => {
    clear(chips);
    search.placeholder = selected.length === 0 ? o.placeholder : "";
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
      // A click on the field opens the list; removing a value does not, and the focus stays
      // where it was, as the × is drawn again.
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
          search.focus();
        },
        "button",
      );
    }
  };

  /** Whether an item has the search in it, as typed or as the value it stands for. */
  const found = (item: PickerItem): boolean => {
    if (o.within) return matchesName(item, query);
    const value = o.read?.(query) ?? query;
    // By the way to it from the level open, not the levels above, which all under it have.
    if (o.levels !== undefined)
      return matchesName(item, query) || (value !== "" && matchesName(item, value));
    return matches(item, query) || (value !== "" && matches(item, value));
  };
  /** The items a search keeps: matches with all under them, and what leads to them. */
  const kept = (items: readonly PickerItem[]): PickerItem[] => {
    const keep = (i: PickerItem): PickerItem | undefined => {
      if (found(i)) return i;
      const children = (i.children ?? []).flatMap((c) => keep(c) ?? []);
      return children.length === 0 ? undefined : { ...i, children };
    };
    return items.flatMap((i) => keep(i) ?? []);
  };
  /** Opens or closes an item of a tree; the list stays where it was scrolled to. */
  const toggle = (id: string): void => {
    const items = o.opened ?? toggled;
    if (!items.delete(id)) items.add(id);
    const { scrollTop } = listEl;
    drawList();
    listEl.scrollTop = scrollTop;
  };
  /** Opens the level of an item, or the top; from the keyboard, the focus stays among the rows. */
  const enter = (id: string | undefined): void => {
    const from = level;
    const inRows = drop.contains(drop.ownerDocument.activeElement);
    stopTyping();
    level = id;
    search.value = "";
    query = "";
    shown = 0;
    drawList();
    listEl.scrollTop = 0;
    if (!inRows) return;
    const rows = allRows();
    (rows.find((r) => r.dataset.id === from) ?? rows[0])?.focus();
  };
  /** The way back up from the level open: each level above it, then itself. */
  const drawPath = (top: string): void => {
    clear(pathEl);
    pathEl.hidden = level === undefined;
    if (level === undefined) return;
    const crumb = (name: string, id: string | undefined): void => {
      const el = createSpan(pathEl, { cls: "hueke-crumb hueke-crumb-parent", text: name });
      // The focus stays in the text, so typing goes on.
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      activatable(
        el,
        () => {
          enter(id);
        },
        "button",
      );
      createSpan(pathEl, { cls: "hueke-crumb-separator", text: ":" });
    };
    crumb(top, undefined);
    for (const id of ancestors(level).reverse()) crumb(byId.get(id)?.label ?? id, id);
    createSpan(pathEl, { cls: "hueke-crumb-name", text: byId.get(level)?.label ?? level });
  };
  /** What is typed as a new item's name, under the level open. */
  const newName = (): string => {
    const typed = query.trim();
    return `${level === undefined ? "" : `${level}:`}${o.read?.(typed) ?? typed}`;
  };
  const addNew = (add: NewItem): void => {
    const name = newName();
    setOpen(false);
    add.run(name);
  };
  /**
   * Under the list, where it stays in sight: adds an item, named as typed, unless there is one or
   * the name cannot be. Returns whether it can be added.
   */
  const drawNew = (add: NewItem): boolean => {
    clear(newEl);
    const name = newName();
    const typed = query.trim() !== "";
    newEl.hidden = typed && byId.has(name);
    if (newEl.hidden) return false;
    const problem = typed ? o.problem?.(name) : undefined;
    if (problem !== undefined) {
      createDiv(newEl, { cls: "hueke-picker-problem", attr: { role: "alert" }, text: problem });
      return false;
    }
    const r = createDiv(newEl, {
      cls: "hueke-picker-row hueke-picker-new",
      attr: { "data-id": name },
    });
    r.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    r.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp") return;
      e.preventDefault();
      (allRows().at(-2) ?? search).focus();
    });
    icon(createSpan(r, { cls: "hueke-picker-twisty" }), "plus");
    createSpan(r, { text: typed ? t("picker.new", { value: name }) : add.text });
    activatable(
      r,
      () => {
        addNew(add);
      },
      "button",
    );
    return true;
  };
  /** The items of the level open, itself first; or what a search finds under it. */
  const levelItems = (searching: boolean): readonly PickerItem[] => {
    const self = level === undefined ? undefined : byId.get(level);
    const under = self?.children ?? o.items;
    if (searching) return itemsUnder(under, found);
    return self ? [{ ...self, children: [] }, ...under] : under;
  };
  /** The first item a search finds, which Enter chooses; not a parent only leading to one. */
  let first: string | undefined;
  /** Whether Enter adds what is typed as a new item, as a search found none. */
  let adds = false;
  const drawList = (): void => {
    // The row with the focus goes: without it the picker would be left, which closes the list.
    if (drop.contains(drop.ownerDocument.activeElement)) search.focus({ preventScroll: true });
    clear(listEl);
    first = undefined;
    const searching = query.trim() !== "";
    const byLevel = o.levels !== undefined;
    if (o.levels !== undefined) drawPath(o.levels);
    const items = byLevel
      ? levelItems(searching)
      : searching
        ? kept(o.items)
        : (o.suggested ?? o.items);
    adds = o.newItem !== undefined && drawNew(o.newItem) && items.length === 0;
    // A new value: what is typed, when no item is it, first in the list.
    const written = query.trim();
    const typed = o.read?.(written) ?? written;
    const isNew =
      o.create && !o.newItem && typed !== "" && !byId.has(typed) && !selected.includes(typed);
    const problem = isNew ? o.problem?.(typed) : undefined;
    if (problem !== undefined)
      createDiv(listEl, { cls: "hueke-picker-problem", attr: { role: "alert" }, text: problem });
    else if (isNew) {
      const r = createDiv(listEl, {
        cls: "hueke-picker-row hueke-picker-new",
        attr: { tabindex: "0", "data-id": typed },
      });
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
    if (query !== shownFor) {
      shown = 0;
      shownFor = query;
    }
    const rows = createDiv(listEl, { cls: "hueke-picker-rows" });
    const row = (item: PickerItem, depth: number): void => {
      const children = item.children ?? [];
      /** Pressing it opens its level, in place of choosing it. */
      const enters = byLevel && children.length > 0;
      const isOpen =
        !byLevel &&
        (searching || (o.opened?.has(item.id) ?? depth <= OPEN_DEPTH !== toggled.has(item.id)));
      const cover = coveredBy(item.id);
      const on = selected.includes(item.id) || cover !== undefined || item.id === o.now;
      const chosen = o.now === undefined ? selected : [...selected, o.now];
      const leads = enters && !on && chosen.some((id) => ancestors(id).includes(item.id));
      if (first === undefined && cover === undefined && (!searching || found(item)))
        first = item.id;
      const r = createDiv(rows, {
        cls: `hueke-picker-row${on ? " is-selected" : ""}${cover !== undefined ? " is-covered" : ""}${leads ? " is-leading" : ""}`,
        attr: {
          role: enters ? "button" : o.single ? "option" : "checkbox",
          ...(!enters && { "aria-checked": String(on) }),
          tabindex: "0",
          title: cover === undefined ? (item.title ?? item.id) : cover,
          "data-id": item.id,
        },
      });
      r.style.paddingInlineStart = `${String((depth - 1) * 1.2 + 0.2)}em`;
      // A click keeps the focus in the text, so typing goes on.
      r.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      const arrow = createSpan(r, { cls: "hueke-picker-twisty" });
      // One level at a time, no row opens in place.
      if (byLevel) arrow.remove();
      else if (children.length > 0) {
        twisty(arrow, r)(isOpen);
        arrow.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!searching) toggle(item.id);
        });
      }
      // Up and down move between the rows, up from the first to the search; in a tree, right opens
      // and left closes.
      r.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const all = allRows();
          const next = all[all.indexOf(r) + (e.key === "ArrowDown" ? 1 : -1)];
          if (next) next.focus();
          else if (e.key === "ArrowUp") search.focus();
        } else if (byLevel && !searching && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          if (e.key === "ArrowRight" ? !enters : level === undefined) return;
          e.preventDefault();
          enter(e.key === "ArrowRight" ? item.id : levelAbove());
        } else if (e.key === (isOpen ? "ArrowLeft" : "ArrowRight")) {
          if (byLevel || searching || children.length === 0) return;
          e.preventDefault();
          toggle(item.id);
          [...listEl.querySelectorAll<HTMLElement>(".hueke-picker-row")]
            .find((x) => x.dataset.id === item.id)
            ?.focus({ preventScroll: true });
        }
      });
      rowText(r, item);
      // A chosen row, or one its chosen parent covers, has a check at its end; no checkboxes.
      if (on || leads) icon(createSpan(r, { cls: "hueke-picker-check" }), "check");
      if (enters) icon(createSpan(r, { cls: "hueke-picker-enter" }), "chevron-right");
      activatable(
        r,
        () => {
          if (enters) enter(item.id);
          else choose(item.id);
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
        // Those under the level open stand in from it.
        row(item, byLevel && !searching && level !== undefined && item.id !== level ? 2 : 1);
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
    // The button keeps the focus in the text, as the rows do.
    listEl.querySelector(".hueke-step-more")?.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
  };

  // The field is a text box: a click goes to the text and opens the list; the chevron toggles.
  // A press outside the text keeps the focus in it, so the list does not close on the way.
  field.addEventListener("mousedown", (e) => {
    if (e.target !== search && search === picker.ownerDocument.activeElement) e.preventDefault();
  });
  field.addEventListener("click", (e) => {
    if (chevron.contains(e.target as Node)) setOpen(!open, true);
    else if (!open) setOpen(true);
    else search.focus();
  });
  search.addEventListener("focus", () => {
    if (!open) setOpen(true, false);
  });
  // Leaving the picker closes the list.
  if (!o.boxed)
    picker.addEventListener("focusout", (e) => {
      if (!picker.contains(e.relatedTarget as Node | null)) setOpen(false);
    });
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
      else if (adds && o.newItem) addNew(o.newItem);
    } else if (e.key === "Backspace" && search.value === "" && level !== undefined) {
      enter(levelAbove());
    } else if (e.key === "Backspace" && search.value === "" && selected.length > 0) {
      change(selected.slice(0, -1));
    } else if (e.key === "ArrowDown" && open) {
      e.preventDefault();
      allRows()[0]?.focus();
    }
  });
  // Escape anywhere in an open list closes the list, not the panel the picker is in.
  picker.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    e.stopPropagation();
    // The text gets the focus while the list is still open, so focusing it does not reopen it.
    search.focus();
    setOpen(false);
  });
  drawChips();
  setOpen(true);
  return picker;
}
