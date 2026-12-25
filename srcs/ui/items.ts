// What there is to choose from: the ledger's accounts, commodities, entities, tags, metadata,
// breakdown names and descriptions, as items a search list, a text field or the editor lists. How
// they are drawn and searched is theirs.

import { compareText, type Commodity, type Hueke } from "@hueke/hueke";
import { t } from "../i18n";
import { breakdownsByUse } from "../ledger/breakdowns";
import { accountsWithoutObligations, catalog, rootRank, type AccountNode } from "../ledger/catalog";
import type { Presenter } from "../ledger/display";
import { documentPath } from "../ledger/documents";
import { entitiesByUse } from "../ledger/entities";
import { commoditiesByUse, metaKeys, metaValues } from "../ledger/input";
import { commodityIndex } from "../ledger/memo";
import { metadataKey } from "../ledger/metadata";
import { obligationAccounts } from "../ledger/navigation";
import { pastDescriptions } from "../ledger/past";
import { headline } from "../ledger/sides";
import { primaryOfKey, tagsByUse, textOfKey, type TagEntry } from "../ledger/tags";
import { knownTimeZones } from "../ledger/timeline";
import type { Host } from "./host";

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

const counted = ([id, count]: readonly [string, number]): PickerItem => ({ id, label: id, count });

/**
 * The ledger's accounts as a tree for a picker, each by its display name, with its name there
 * beside it, and the marker of its type; obligation accounts without the obligations under them.
 */
export function accountItems(ledger: Hueke): PickerItem[] {
  const item = (n: AccountNode): PickerItem => ({
    id: n.account,
    label: n.label,
    ...(n.written !== undefined && { note: n.written }),
    title: n.title,
    marker: n.type ?? "none",
    children: n.children.map(item),
  });
  return accountsWithoutObligations(ledger).map(item);
}

/**
 * The accounts a new one can go under, as a tree: the ledger's, and each root it declares though
 * nothing is under it yet, or a built-in one of a type it declares none of; not an obligation's
 * account, whose sub-accounts are obligations.
 */
export function parentItems(ledger: Hueke): PickerItem[] {
  const obligations = new Set(obligationAccounts(ledger));
  const keep = (items: readonly PickerItem[]): PickerItem[] =>
    items
      .filter((i) => !obligations.has(i.id))
      .map((i) => ({ ...i, children: keep(i.children ?? []) }));
  const items = keep(accountItems(ledger));
  const there = new Set(items.map((i) => i.id));
  const declared = new Set(ledger.roots.filter((r) => !r.builtin).map((r) => r.type));
  const roots = ledger.roots.filter(
    (r) => !there.has(r.name) && (!r.builtin || !declared.has(r.type)),
  );
  const rank = rootRank(ledger);
  return [
    ...items,
    ...roots.map((r) => ({ id: r.name, label: r.name, title: r.name, marker: r.type })),
  ].sort((a, b) => rank(a.id) - rank(b.id));
}

/** What a commodity is found by: its code, display name and aliases. */
const commodityTexts = (c: Commodity): string =>
  [...new Set([c.id, c.displayName ?? c.id, ...c.aliases.map((a) => a.text)])].join(" · ");

/** The ledger's commodities to write, those used most first, each with how often it is. */
export function commodityItems(ledger: Hueke): PickerItem[] {
  const byId = commodityIndex(ledger);
  return commoditiesByUse(ledger).map(([id, count]) => {
    const c = byId.get(id);
    const name = c?.displayName;
    return {
      id,
      label: id,
      title: c ? commodityTexts(c) : id,
      ...(name !== undefined && name !== id && { note: name }),
      count,
    };
  });
}

/**
 * The ledger's commodities as the catalog lists them, to choose among what there is: by code, with
 * the display name and whether it is an item faint beside it.
 */
export function listedCommodityItems(ledger: Hueke): PickerItem[] {
  const byId = commodityIndex(ledger);
  return catalog(ledger).commodities.map((c) => {
    const note = [c.displayName, c.item ? t("catalog.item") : undefined].filter(
      (x): x is string => x !== undefined,
    );
    const commodity = byId.get(c.id);
    return {
      id: c.id,
      label: c.id,
      title: commodity ? commodityTexts(commodity) : c.id,
      ...(note.length > 0 && { note: note.join(" · ") }),
    };
  });
}

/** An entity for a picker: the display name, with `@id` at the end when it differs. */
function entityItem(e: { readonly id: string; readonly name: string }): PickerItem {
  return { id: e.id, label: e.name, title: e.id, ...(e.name !== e.id && { note: `@${e.id}` }) };
}

/**
 * The ledger's entities for a picker, those written most first, each with how often it is: the
 * picker is where an entity is chosen on the page, as the catalog lists them.
 */
export function entityItems(ledger: Hueke): PickerItem[] {
  return countedItems(entitiesByUse(ledger), entityItem, (e) => e.count);
}

/**
 * The ledger's plain tags, of the scope `tag`, and group ledgers' `shared:<name>`, for a picker,
 * those written most first, each with how often it is: as written, `#travel`, its value the key
 * Core reads, `tag:travel`. Primary tags are among them, marked, and found by `^travel` too.
 */
export function tagItems(ledger: Hueke): PickerItem[] {
  return countedItems(
    tagsByUse(ledger).filter((x) => primaryOfKey(x.key) !== undefined),
    (x) => ({
      id: x.key,
      label: x.text,
      title: x.primary ? `${x.key} ^${primaryOfKey(x.key) ?? ""}` : x.key,
      ...(x.primary && { note: t("tag.primary") }),
    }),
    (x) => x.count,
  );
}

/**
 * The ledger's tags that `keep` keeps, by name alone, as where they are written gives them their
 * sigil; those used as a primary tag marked, and first where one is chosen (`primary`).
 */
export const tagNameItems = (
  ledger: Hueke,
  keep: (x: TagEntry) => boolean,
  primary = false,
): PickerItem[] =>
  tagsByUse(ledger)
    .filter(keep)
    .sort((a, b) => (primary ? Number(b.primary) - Number(a.primary) : 0))
    .map((x) => {
      const id = textOfKey(x.key).slice(1);
      return {
        id,
        label: id,
        title: `#${id} ^${id}`,
        count: x.count,
        ...(x.primary && { note: t("tag.primary") }),
      };
    });

/** Whether a tag is a plain one, not a group ledger's or of another scope. */
export const isPlain = (x: TagEntry): boolean => x.key.startsWith("tag:");

/** The descriptions written before, each with the amount of its last transaction. */
export const pastItems = (c: { readonly ledger: Hueke; readonly show: Presenter }): PickerItem[] =>
  [...pastDescriptions(c.ledger)].map(([text, past]) => {
    const { amounts, account } = headline(c.ledger, past[0].postings);
    return {
      id: text,
      label: text,
      ...(amounts.length > 0 && {
        note: amounts.map((a) => c.show.amount(a, account)).join(", "),
      }),
      count: past.length,
    };
  });

/** The ledger's breakdown names, those with the most lines first, each with how many. */
export const breakdownItems = (ledger: Hueke): PickerItem[] =>
  breakdownsByUse(ledger).map((x) => counted([x.name, x.count]));

/** The metadata keys the ledger uses, then those it only knows, found by their names too. */
export function metaKeyItems(ledger: Hueke): PickerItem[] {
  const used = metaKeys(ledger);
  const among = new Set(used.map(([key]) => key));
  return [
    ...used.map(counted),
    ...ledger.metadataKeys
      .filter((k) => !among.has(k.key))
      .map(({ key }) => ({ id: key, label: key })),
  ].map((item) => {
    const name = metadataKey(ledger, ledger.root, item.id)?.displayName;
    return name === undefined || name === item.id
      ? item
      : { ...item, title: `${item.id} · ${name}`, note: name };
  });
}

/** What a value of a metadata key written in the module at `source` is chosen from. */
export function metaItems(
  c: { readonly ledger: Hueke; readonly host: Host },
  source: string,
  key: string,
): readonly PickerItem[] {
  const declared = metadataKey(c.ledger, source, key);
  if (declared?.choices) return declared.choices.map((id) => ({ id, label: id }));
  return declared?.type === "file" ? documentItems(c.host, source) : metaValueItems(c.ledger, key);
}

/** The files a document can name, as the module at `source` writes their paths. */
export const documentItems = (host: Host, source: string): PickerItem[] =>
  host.documents().map((path) => {
    const name = path.lastIndexOf("/") + 1;
    return {
      id: documentPath(source, path),
      label: path.slice(name),
      title: path,
      ...(name > 0 && { note: path.slice(0, name - 1) }),
    };
  });

/** The values the ledger gives a metadata key; not those over several lines. */
export const metaValueItems = (ledger: Hueke, key: string): PickerItem[] =>
  metaValues(ledger, key)
    .filter(([value]) => value !== "" && !value.includes("\n"))
    .map(counted);

/** The time zones to choose from: those given first, then all the platform knows. */
export const zoneItems = (first: Iterable<string>): PickerItem[] =>
  [...new Set([...first, ...knownTimeZones()])].map((z) => ({ id: z, label: z }));
