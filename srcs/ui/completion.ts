// The names listed while a ledger file is typed: what the place at the cursor wants (hueke's
// names, by `srcs/ledger/complete.ts`), from the ledger as last loaded, those used most first.
// The platform draws the list and puts the one chosen in the text.

import type { Hueke } from "@hueke/hueke";
import { accountsByUse } from "../ledger/account";
import type { Completion } from "../ledger/complete";
import { ledgerOfModule } from "../ledger/groups";
import { commodityIndex } from "../ledger/memo";
import { metadataKey } from "../ledger/metadata";
import { primaryOfKey, type TagEntry } from "../ledger/tags";
import { accountMarker } from "../ledger/tree";
import type { Host } from "./host";
import {
  entityItems,
  commodityItems,
  metaItems,
  metaKeyItems,
  tagNameItems,
  type PickerItem,
} from "./items";

/** A name listed, and what is written for it in place of what was typed. */
export interface Suggestion {
  readonly item: PickerItem;
  readonly text: string;
}

/**
 * The names for `wanted` in the module at `source`, best first; `rest` is the line after it. None
 * once a name is typed in full, so that Enter ends the line.
 */
export function suggestions(
  loaded: Hueke,
  host: Host,
  source: string,
  wanted: Completion,
  rest: string,
): Suggestion[] {
  const { query } = wanted;
  const ledger = ledgerOfModule(loaded, source);
  if (!ledger) return [];
  // A value may be left out, and Enter then goes on to the next line; a choice may not.
  if (
    wanted.kind === "metaValue" &&
    query === "" &&
    !metadataKey(ledger, source, wanted.key)?.choices
  )
    return [];
  const items = itemsFor({ ledger, host }, source, wanted);
  if (items.some((i) => i.id === query) || (wanted.kind === "commodity" && isAlias(ledger, query)))
    return [];
  return items
    .flatMap((item) => {
      const rank = rankOf(item, query);
      return rank === undefined ? [] : [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => ({ item, text: written(item.id, wanted, rest) }));
}

function itemsFor(
  c: { readonly ledger: Hueke; readonly host: Host },
  source: string,
  wanted: Completion,
): readonly PickerItem[] {
  const { ledger } = c;
  switch (wanted.kind) {
    case "account":
      return accountsByUse(ledger).map(({ account: { id, displayName }, count }) => ({
        id,
        label: id,
        marker: accountMarker(ledger, id),
        ...(displayName !== undefined && { title: displayName, note: displayName }),
        count,
      }));
    case "commodity":
      return commodityItems(ledger);
    case "entity":
      return entityItems(ledger);
    case "tag":
      return tagNameItems(ledger, isWritten);
    case "primary":
      return tagNameItems(ledger, isWritten, true);
    case "metaKey":
      return metaKeyItems(ledger);
    case "metaValue":
      return metaItems(c, source, wanted.key);
  }
}

/** Whether a tag is one to write by hand: a plain one, or a group ledger's as a whole. */
const isWritten = (x: TagEntry): boolean => primaryOfKey(x.key) !== undefined;

const isAlias = (ledger: Hueke, text: string): boolean =>
  [...commodityIndex(ledger).values()].some((c) => c.aliases.some((a) => a.text === text));

/** How well an item fits: from its start, from a part of it, or anywhere; undefined for not. */
function rankOf(item: PickerItem, query: string): number | undefined {
  const q = query.toLocaleLowerCase();
  const names = [item.id, item.label].map((x) => x.toLocaleLowerCase());
  if (names.some((x) => x.startsWith(q))) return 0;
  if (names.some((x) => x.includes(`:${q}`))) return 1;
  const all = [...names, (item.title ?? "").toLocaleLowerCase()];
  return all.some((x) => x.includes(q)) ? 2 : undefined;
}

function written(id: string, wanted: Completion, rest: string): string {
  if (wanted.kind === "metaKey") return rest.startsWith(":") ? id : `${id}: `;
  // As a value has to be quoted (hueke docs/dsl/lexical.md, "Strings and values").
  if (wanted.kind === "metaValue" && (/;|^".*"$/.test(id) || id.trim() !== id))
    return `"${id.replace(/[\\"]/g, "\\$&")}"`;
  return id;
}
