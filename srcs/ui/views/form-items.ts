// What a form's fields choose from: the ledger's accounts, or a new one; and what its text fields
// list while they have the focus: the commodities, the metadata and the breakdown names it uses,
// those used most first.

import type { Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import { breakdownsByUse } from "../../ledger/breakdowns";
import { commoditiesByUse, halfWidth, metaKeys, metaValues } from "../../ledger/input";
import { isBelow, obligationAccounts } from "../../ledger/navigation";
import { accountMarker } from "../../ledger/tree";
import { addText, type ChipFieldOptions } from "./chips";
import { accountItems } from "./conditions";
import { accountProblem } from "./form-foot";
import type { PageContext } from "./page";
import type { PickerItem } from "./pickers/items";

/**
 * How a form's account is chosen, `field` being its name: a level of accounts at a time, or a new
 * one, from its own form over this one, and chosen once it is written. An obligation, which is not
 * listed, and a new one, which Core takes as declared, are taken as typed.
 */
export function accountChoice(
  c: PageContext,
  field: string,
): Omit<ChipFieldOptions, "selected" | "onChange"> {
  const { ledger } = c;
  return {
    items: accountItems(ledger),
    levels: t("account.all"),
    marker: (id) => accountMarker(ledger, id),
    read: halfWidth,
    problem: (name) => accountProblem(ledger, name),
    add: addText(field),
    single: true,
    sheet: field,
    newItem: {
      text: t("accountForm.new"),
      run: (name, take) => {
        const known =
          ledger.accounts.some((a) => a.id === name) ||
          obligationAccounts(ledger).some((o) => isBelow(name, o));
        if (known) {
          take(name);
          return;
        }
        const created = (account: string): void => {
          take(account);
          // The form was drawn again as the ledger reloaded, before it had the account.
          c.redraw();
        };
        c.popup({ kind: "accountForm", seed: { name, created } });
      },
    },
  };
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
  const order = new Map(ledger.roots.map((r, i) => [r.name, i]));
  const rank = (id: string): number => order.get(id) ?? order.size;
  return [
    ...items,
    ...roots.map((r) => ({ id: r.name, label: r.name, title: r.name, marker: r.type })),
  ].sort((a, b) => rank(a.id) - rank(b.id));
}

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
