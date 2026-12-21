// What every picker lists: an item, how a search matches it, how a row shows it, and items
// counted by how often they are used.

import { compareText } from "@hueke/hueke";
import { knownTimeZones } from "../../../ledger/timeline";
import { createSpan } from "../../dom";

export interface PickerItem {
  /** The value chosen. */
  readonly id: string;
  readonly label: string;
  /** More text the search looks in, shown as a tooltip, such as an ID or a display name. */
  readonly title?: string;
  /** The account type of the marker before the label. */
  readonly marker?: string;
  /**
   * Faint text at the end of the row, such as an entity's `@id` or an account's name as written;
   * cut short when too long.
   */
  readonly note?: string;
  /** The way to it as written, where its label is a way with other names on it (`itemsUnder`). */
  readonly path?: string;
  /**
   * How many there are of it, shown last as `(count)`, such as how often a tag is written; or how
   * many of them pass a view's conditions and how many there are in all, as `(passed/all)`.
   */
  readonly count?: number | readonly [number, number];
  readonly children?: readonly PickerItem[];
}

/** The time zones to choose from: those given first, then all the platform knows. */
export const zoneItems = (first: Iterable<string>): PickerItem[] =>
  [...new Set([...first, ...knownTimeZones()])].map((z) => ({ id: z, label: z }));

/** How long the list waits after a keystroke before it follows, in milliseconds. */
export const TYPING_PAUSE = 100;

/**
 * Runs `follow` once typing in `input` pauses, and once an input method ends composing text.
 * Composing is not waited out: some phone keyboards compose every word, which would leave the
 * list behind until a space. Returns what drops a pause under way.
 */
export function onTyping(
  input: HTMLInputElement,
  follow: () => void,
  pause = TYPING_PAUSE,
): () => void {
  let typing: number | undefined;
  const wait = (): void => {
    window.clearTimeout(typing);
    typing = window.setTimeout(() => {
      if (input.isConnected) follow();
    }, pause);
  };
  input.addEventListener("input", wait);
  input.addEventListener("compositionend", wait);
  return () => {
    window.clearTimeout(typing);
  };
}

/** Whether an item's ID, label or title has the search in it, ignoring case. */
export function matches(item: PickerItem, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  return [item.id, item.label, item.title ?? ""].some((x) => x.toLocaleLowerCase().includes(q));
}

/**
 * Whether an item of a tree has the search in its own name, as shown or as written, which is its
 * note, not in the ID's other parts.
 */
export function matchesName(item: PickerItem, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  return [item.label, item.path ?? item.note ?? ""].some((x) => x.toLocaleLowerCase().includes(q));
}

/**
 * The items of a tree a search finds, with all under them, one after another: each labelled by
 * the way to it from `items`, such as `Bank:Savings`, which `found` gets as its label, and with
 * the way as written as its path, where a level on it shows another name.
 */
export function itemsUnder(
  items: readonly PickerItem[],
  found: (item: PickerItem) => boolean,
): PickerItem[] {
  const under = (item: PickerItem, above: string, written: string, all: boolean): PickerItem[] => {
    const { children = [], ...rest } = item;
    const label = `${above}${item.label}`;
    const path = `${written}${item.note ?? item.label}`;
    const flat = { ...rest, label, ...(path !== label && { path }) };
    const kept = all || found(flat);
    return [
      ...(kept ? [flat] : []),
      ...children.flatMap((c) => under(c, `${label}:`, `${path}:`, kept)),
    ];
  };
  return items.flatMap((i) => under(i, "", "", false));
}

/** A row's label, and its note at the end. */
export function rowText(row: HTMLElement, item: PickerItem): void {
  if (item.marker !== undefined)
    createSpan(row, { cls: `hueke-tree-marker hueke-type-${item.marker}` });
  createSpan(row, { cls: "hueke-picker-label", text: item.label });
  if (item.note !== undefined) createSpan(row, { cls: "hueke-picker-note", text: item.note });
  if (item.count !== undefined)
    createSpan(row, {
      cls: "hueke-picker-count",
      text:
        typeof item.count === "number"
          ? `(${String(item.count)})`
          : `(${String(item.count[0])}/${String(item.count[1])})`,
    });
}

/**
 * Items with how often each is used, for a title's list: `(all)`, in the entries' order; or, with
 * `passed`, how many pass a view's conditions too, `(passed/all)`, from most passed to least,
 * then most used, then by ID.
 */
export function countedItems<T>(
  entries: readonly T[],
  item: (entry: T) => PickerItem,
  all: (entry: T) => number,
  passed?: (entry: T) => number,
): PickerItem[] {
  if (!passed) return entries.map((e) => ({ ...item(e), count: all(e) }));
  return entries
    .map((e) => ({ e, item: item(e), all: all(e), passed: passed(e) }))
    .sort((a, b) => b.passed - a.passed || b.all - a.all || compareText(a.item.id, b.item.id))
    .map((x) => ({ ...x.item, count: [x.passed, x.all] as const }));
}
