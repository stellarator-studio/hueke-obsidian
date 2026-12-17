// What a form's text fields list while they have the focus: the ledger's commodities, the
// metadata and the breakdown names it uses, those used most first.

import type { Hueke } from "@hueke/hueke";
import { breakdownsByUse } from "../../ledger/breakdowns";
import { commoditiesByUse, metaKeys, metaValues } from "../../ledger/input";
import type { PickerItem } from "./pickers/items";

/** The ledger's commodities, found by their code, display name or alias. */
export function commodityItems(ledger: Hueke): PickerItem[] {
  const byId = new Map(ledger.commodities.map((c) => [c.id, c]));
  return commoditiesByUse(ledger).map(([id, count]) => {
    const c = byId.get(id);
    const name = c?.displayName;
    const texts = [id, name, ...(c?.aliases.map((a) => a.text) ?? [])];
    return {
      id,
      label: id,
      title: [...new Set(texts.filter((x) => x !== undefined))].join(" · "),
      ...(name !== undefined && name !== id && { note: name }),
      count,
    };
  });
}

/** The names of the ledger's breakdown lines. */
export const lineNameItems = (ledger: Hueke): PickerItem[] =>
  breakdownsByUse(ledger).map((x) => counted([x.name, x.count]));

const counted = ([id, count]: readonly [string, number]): PickerItem => ({ id, label: id, count });

/** The metadata keys the ledger uses. */
export const metaKeyItems = (ledger: Hueke): PickerItem[] => metaKeys(ledger).map(counted);

/** The values the ledger gives a metadata key; not those over several lines. */
export const metaValueItems = (ledger: Hueke, key: string): PickerItem[] =>
  metaValues(ledger, key)
    .filter(([value]) => value !== "" && !value.includes("\n"))
    .map(counted);
