// The account breadcrumb in a tab's pinned header, as Obsidian draws a note's path, separated by
// ":" as an account's name is. The levels above are links back to them. The current account opens
// its sub-accounts as a tree in a search list, where an arrow opens the accounts below in place
// and a click moves to one. On a narrow view the levels between the top and the parent fold into
// "…", which lists them in a menu. The account tab uses it for its account, in both its modes.

import type { Hueke, Id } from "@hueke/hueke";
import { t } from "../../../i18n";
import {
  breadcrumb,
  isBelow,
  obligationOf,
  shownAccount,
  type Crumb,
} from "../../../ledger/navigation";
import { activatable, clear, createDiv, createSpan } from "../../dom";
import { icon } from "../../icons";
import { accountItems } from "../conditions";
import type { PageContext } from "../context";
import { finder } from "../pickers/finder";
import type { PickerItem } from "../pickers/items";

export class AccountBreadcrumb {
  /** The accounts opened in the tree, kept so it opens again as it was left. */
  readonly #opened = new Set<string>();

  /**
   * Draws the breadcrumb of `account` ("" for the top) into the pinned title. `go` moves to an
   * account, as a step of navigation.
   */
  draw(c: PageContext, title: HTMLElement, account: Id, go: (account: Id) => void): void {
    clear(title);
    title.classList.add("hueke-popover-anchor");
    const path = createDiv(title, { cls: "hueke-breadcrumb hueke-path" });
    // An obligation's own name is never shown: its level is "Repayment history".
    const obligation = obligationOf(c.ledger, account);
    const crumbs: readonly Crumb[] = [
      { name: t("account.all"), account: "" },
      ...breadcrumb(c.ledger, shownAccount(c.ledger, account)),
      ...(obligation === undefined ? [] : [{ name: t("obligation.history"), account: obligation }]),
    ];
    const parents = crumbs.slice(0, -1);
    const current = crumbs.at(-1) ?? { name: t("account.all"), account: "" };
    const folded = parents.slice(1, -1);
    const part = (cls = ""): HTMLElement => createSpan(path, { cls: `hueke-crumb-part ${cls}` });
    const separator = (el: HTMLElement): void => {
      createSpan(el, { cls: "hueke-crumb-separator", text: ":" });
    };
    parents.forEach((p, i) => {
      if (i === 1 && folded.length > 0) {
        const more = part("is-more");
        const dots = createSpan(more, {
          cls: "hueke-crumb hueke-crumb-parent",
          text: "…",
          attr: {
            "aria-label": t("account.levels"),
            "aria-haspopup": "menu",
          },
        });
        activatable(
          dots,
          () => {
            c.host.showMenu(
              folded.map((f) => ({
                title: f.name,
                icon: "folder",
                checked: false,
                onClick: () => {
                  go(f.account);
                },
              })),
              dots,
            );
          },
          "button",
        );
        separator(more);
      }
      const el = part(i > 0 && i < parents.length - 1 ? "is-folded" : "");
      const link = createSpan(el, { cls: "hueke-crumb hueke-crumb-parent", text: p.name });
      link.setAttribute("title", p.account === "" ? p.name : p.account);
      activatable(link, () => {
        go(p.account);
      });
      separator(el);
    });
    const children = subTree(c.ledger, account);
    const here = createSpan(part("is-current-part"), {
      cls: `hueke-crumb is-current${children.length > 0 ? " hueke-menu-button" : ""}`,
      attr: {
        title: current.account === "" || obligation !== undefined ? current.name : current.account,
      },
    });
    createSpan(here, { cls: "hueke-crumb-name", text: current.name });
    if (children.length === 0) return;
    icon(createSpan(here, { cls: "hueke-menu-chevron" }), "chevron-down");
    // The account's name stays its accessible name; the role says it opens a list.
    const toggle = finder(here, title, current.name, () => ({
      items: children,
      opened: this.#opened,
      within: true,
      onChoose: go,
    }));
    activatable(here, toggle, "button");
  }
}

/**
 * The accounts under `account` (the roots for ""), as a tree for the list, each with how many
 * accounts are right under it. Obligations are left out, as in the account pickers.
 */
function subTree(ledger: Hueke, account: Id): readonly PickerItem[] {
  const counted = (i: PickerItem): PickerItem => {
    const children = (i.children ?? []).map(counted);
    return { ...i, children, ...(children.length > 0 && { count: children.length }) };
  };
  const all = accountItems(ledger).map(counted);
  if (account === "") return all;
  const find = (items: readonly PickerItem[]): PickerItem | undefined => {
    for (const i of items) {
      if (i.id === account) return i;
      if (isBelow(account, i.id)) return find(i.children ?? []);
    }
    return undefined;
  };
  return find(all)?.children ?? [];
}
