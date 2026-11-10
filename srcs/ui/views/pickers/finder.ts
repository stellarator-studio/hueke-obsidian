// Finders: a search box with a list under it to choose one item, showing some suggestions
// before anything is typed; a tree finder lists a tree, such as accounts, whose items open in
// place.

import { t } from "../../../i18n";
import { activatable, clear, createDiv, createEl, createSpan } from "../../dom";
import { twisty } from "../tree";
import { matches, type PickerItem, rowText, onTyping } from "./items";
import { fitBelow, floating } from "./floating";

export interface FinderOptions {
  /** Every item, which the search looks through. */
  readonly items: readonly PickerItem[];
  /** The items listed before anything is typed. */
  readonly suggested: readonly PickerItem[];
  /** The item shown now, marked in the list. */
  readonly current: string;
  /** Whether there is a search box; without one, every suggested item is listed. */
  readonly searchable: boolean;
  onChoose(id: string): void;
  /**
   * After the list removed itself, on Escape or a press outside it. It must not draw the page
   * again: the press may be on something about to be clicked. On Escape the focus, which was in
   * the list, is to go back to what opened it.
   */
  onClose(by: "escape" | "outside"): void;
}

/**
 * A list floating under its parent, to choose one item, with a search box on top when it is
 * searchable. A press outside the parent or Escape closes it. Returns what takes the focus first: the
 * search box, else the first item.
 */
export function finder(parent: HTMLElement, o: FinderOptions): HTMLElement {
  const s = searchList(parent, "hueke-finder", o);
  return s.start(() => {
    const q = s.search.value;
    const items = q.trim() === "" ? o.suggested : o.items.filter((i) => matches(i, q));
    if (items.length === 0) {
      createDiv(s.list, { cls: "hueke-empty", text: t("picker.none") });
      return undefined;
    }
    for (const item of items) s.row(item, item.id === o.current ? " is-selected" : "");
    return items[0]?.id;
  });
}

export interface TreeFinderOptions {
  /** The items as a tree; an item's children open under it. */
  readonly items: readonly PickerItem[];
  readonly searchable: boolean;
  /** The items opened, kept by the caller so the list opens again as it was left. */
  readonly opened: Set<string>;
  onChoose(id: string): void;
  /** As `floating`'s: after the list removed itself, without drawing the page again. */
  onClose(by: "escape" | "outside"): void;
}

/**
 * A tree floating under its parent, to choose one item: a click on an item chooses it, its arrow
 * opens or closes the items under it, in place. Opening and closing draw the list alone and keep
 * where it was scrolled to. A search keeps the matches with the items leading to them, all open.
 * Returns what takes the focus first: the search box, else the first item.
 */
export function treeFinder(parent: HTMLElement, o: TreeFinderOptions): HTMLElement {
  const s = searchList(parent, "hueke-finder hueke-tree-finder", o);
  const { box, search, list: listEl } = s;
  const draw = (focus?: string): string | undefined => {
    // Drawn again in place, as an item opens or closes, the list and the box keep where they were
    // scrolled to; a new search starts at the top.
    const scrolled =
      focus === undefined ? ([0, 0] as const) : ([listEl.scrollTop, box.scrollTop] as const);
    clear(listEl);
    let first: string | undefined;
    const q = search.value;
    const searching = q.trim() !== "";
    // An item's own name and display name, not its full path: under one account, every path
    // would have the account's name in it.
    const hit = (i: PickerItem): boolean => {
      const needle = q.trim().toLocaleLowerCase();
      return [i.label, ...(i.title?.split(" · ").slice(1) ?? [])].some((x) =>
        x.toLocaleLowerCase().includes(needle),
      );
    };
    const keep = (i: PickerItem): PickerItem | undefined => {
      if (hit(i)) return i;
      const children = (i.children ?? []).flatMap((c) => keep(c) ?? []);
      return children.length === 0 ? undefined : { ...i, children };
    };
    const items = searching ? o.items.flatMap((i) => keep(i) ?? []) : o.items;
    if (items.length === 0) {
      createDiv(listEl, { cls: "hueke-empty", text: t("picker.none") });
      return undefined;
    }
    const row = (item: PickerItem, depth: number): void => {
      const children = item.children ?? [];
      const open = searching || o.opened.has(item.id);
      if (first === undefined && (!searching || hit(item))) first = item.id;
      const r = s.row(item);
      r.style.paddingInlineStart = `${String((depth - 1) * 1.2 + 0.4)}em`;
      const arrow = createSpan(r, { cls: "hueke-picker-twisty" });
      // Before the item's name.
      r.prepend(arrow);
      if (children.length > 0) {
        twisty(arrow, r)(open);
        arrow.addEventListener("click", (e) => {
          // The row would choose the item.
          e.stopPropagation();
          if (searching) return;
          if (o.opened.has(item.id)) o.opened.delete(item.id);
          else o.opened.add(item.id);
          draw(item.id);
        });
        // On the keyboard, right opens and left closes, as in a tree.
        r.addEventListener("keydown", (e) => {
          if (searching || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
          e.preventDefault();
          if (e.key === "ArrowRight") o.opened.add(item.id);
          else o.opened.delete(item.id);
          draw(item.id);
        });
      }
      if (focus === item.id) r.focus({ preventScroll: true });
      if (open) for (const c of children) row(c, depth + 1);
    };
    for (const item of items) row(item, 1);
    [listEl.scrollTop, box.scrollTop] = scrolled;
    return first;
  };
  return s.start(draw);
}

interface ListOptions {
  readonly searchable: boolean;
  onChoose(id: string): void;
  onClose(by: "escape" | "outside"): void;
}

/** What both finders share: the floating box, the search box over the list, and the keys. */
interface SearchList {
  readonly box: HTMLElement;
  readonly search: HTMLInputElement;
  readonly list: HTMLElement;
  /** A row at the end of the list that chooses `item`, with the classes `extra` besides. */
  row(item: PickerItem, cls?: string): HTMLElement;
  /**
   * Lists the rows with `draw`, again as the search changes, and returns what takes the focus
   * first. `draw` lists the rows into the cleared list and returns the item Enter chooses.
   */
  start(draw: () => string | undefined): HTMLElement;
}

function searchList(parent: HTMLElement, cls: string, o: ListOptions): SearchList {
  const box = floating(parent, cls, (by) => {
    o.onClose(by);
  });
  const searchBox = createDiv(box, { cls: "search-input-container" });
  const search = createEl(searchBox, "input", {
    type: "search",
    placeholder: t("picker.search"),
  });
  if (!o.searchable) searchBox.hidden = true;
  const list = createDiv(box, { cls: "hueke-picker-list" });
  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(".hueke-picker-row")];
  /** Up and down move between the rows shown; up from the first goes to the search. */
  const arrows = (e: KeyboardEvent): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const shown = rows();
    const at = shown.indexOf(e.currentTarget as HTMLElement);
    const next = shown[e.key === "ArrowDown" ? at + 1 : at - 1];
    if (next) next.focus();
    else if (e.key === "ArrowUp" && o.searchable) search.focus();
  };
  return {
    box,
    search,
    list,
    row(item, extra = "") {
      const r = createDiv(list, {
        cls: `hueke-picker-row${extra}`,
        attr: { title: item.title ?? item.id },
      });
      r.addEventListener("keydown", arrows);
      rowText(r, item);
      activatable(
        r,
        () => {
          o.onChoose(item.id);
        },
        "button",
      );
      return r;
    },
    start(draw) {
      let first: string | undefined;
      const redraw = (): void => {
        clear(list);
        first = draw();
      };
      const stopTyping = onTyping(search, redraw);
      search.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          stopTyping();
          redraw();
          if (first !== undefined) o.onChoose(first);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          rows()[0]?.focus();
        }
      });
      redraw();
      fitBelow(box);
      return o.searchable ? search : (rows()[0] ?? search);
    },
  };
}
