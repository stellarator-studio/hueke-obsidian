// The account breadcrumb in a tab's pinned header, as Obsidian draws a note's path, separated by
// ":" as an account's name is. The levels above are links back to them. The current account opens
// its sub-accounts as a tree floating under it, where an arrow opens the accounts below in place
// and a click moves to one. On a narrow view the levels between the top and the parent fold into
// "…", which lists them. The account tab uses it for its account, in both its modes.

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
import type { PageContext } from "../page";
import { finder, treeFinder } from "../pickers/finder";
import type { PickerItem } from "../pickers/items";

/** Which list floats under the breadcrumb: the sub-accounts, or the levels folded into "…". */
type Menu = "" | "children" | "levels";
/** Lists longer than this have a search box. */
const SEARCHED = 10;

export class AccountBreadcrumb {
  /** The list open under the breadcrumb. */
  #menu: Menu = "";
  /** Set by opening a list: the next drawing focuses it, and only that one. */
  #focusMenu = false;
  /** Set by closing a list from its trigger: the next drawing focuses the trigger again. */
  #focusTrigger: Menu = "";
  /** The accounts opened in the tree, kept so it opens again as it was left. */
  readonly #opened = new Set<string>();

  /** Closes the lists, as when the tab moves to another account. */
  reset(): void {
    this.#menu = "";
  }

  /**
   * Draws the breadcrumb of `account` ("" for the top) into the pinned title. `go` moves to an
   * account, as a step of navigation.
   */
  draw(c: PageContext, title: HTMLElement, account: Id, go: (account: Id) => void): void {
    clear(title);
    title.classList.add("hueke-popover-anchor");
    const path = createDiv(title, { cls: "hueke-breadcrumb hueke-path" });
    const move = (to: Id): void => {
      this.#menu = "";
      go(to);
    };
    // An obligation's own name is never shown: its level is "Repayment history".
    const obligation = obligationOf(c.ledger, account);
    const crumbs: readonly Crumb[] = [
      { name: t("account.all"), account: "" },
      ...breadcrumb(shownAccount(c.ledger, account)),
      ...(obligation === undefined ? [] : [{ name: t("obligation.history"), account: obligation }]),
    ];
    const parents = crumbs.slice(0, -1);
    const current = crumbs.at(-1) ?? { name: t("account.all"), account: "" };
    const folded = parents.slice(1, -1);
    const part = (cls = ""): HTMLElement => createSpan(path, { cls: `hueke-crumb-part ${cls}` });
    const separator = (el: HTMLElement): void => {
      createSpan(el, { cls: "hueke-crumb-separator", text: ":" });
    };
    /** What opens each list, to mark it open and to take the focus back. */
    const triggers = new Map<Menu, HTMLElement>();
    const open = (menu: Menu): void => {
      // Closing from its trigger draws the trigger again: the focus goes back to the new one.
      this.#focusTrigger = this.#menu === menu ? menu : "";
      this.#menu = this.#menu === menu ? "" : menu;
      this.#focusMenu = this.#menu !== "";
      c.redraw();
    };
    parents.forEach((p, i) => {
      if (i === 1 && folded.length > 0) {
        const more = part("is-more");
        const dots = createSpan(more, {
          cls: "hueke-crumb hueke-crumb-parent",
          text: "…",
          attr: {
            "aria-label": t("account.levels"),
            "aria-expanded": String(this.#menu === "levels"),
          },
        });
        triggers.set("levels", dots);
        activatable(
          dots,
          () => {
            open("levels");
          },
          "button",
        );
        separator(more);
      }
      const el = part(i > 0 && i < parents.length - 1 ? "is-folded" : "");
      const link = createSpan(el, { cls: "hueke-crumb hueke-crumb-parent", text: p.name });
      link.setAttribute("title", p.account === "" ? p.name : p.account);
      activatable(link, () => {
        move(p.account);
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
    let chevron: HTMLElement | undefined;
    if (children.length > 0) {
      chevron = createSpan(here, { cls: "hueke-menu-chevron" });
      icon(chevron, this.#menu === "children" ? "chevron-up" : "chevron-down");
      // The account's name stays its accessible name; the role says it opens a list.
      here.setAttribute("aria-haspopup", "tree");
      here.setAttribute("aria-expanded", String(this.#menu === "children"));
      triggers.set("children", here);
      activatable(
        here,
        () => {
          open("children");
        },
        "button",
      );
    }

    triggers.get(this.#focusTrigger)?.focus();
    this.#focusTrigger = "";
    if (this.#menu === "") return;
    const menu = this.#menu;
    const onClose = (by: "escape" | "outside"): void => {
      this.#menu = "";
      const trigger = triggers.get(menu);
      trigger?.setAttribute("aria-expanded", "false");
      if (menu === "children" && chevron) {
        clear(chevron);
        icon(chevron, "chevron-down");
      }
      if (by === "escape") trigger?.focus();
    };
    let first: HTMLElement;
    if (menu === "children") {
      first = treeFinder(title, {
        items: children,
        searchable: countItems(children) > SEARCHED,
        opened: this.#opened,
        onChoose: move,
        onClose,
      });
    } else {
      const levels = folded.map((p) => ({ id: p.account, label: p.name, title: p.account }));
      first = finder(title, {
        items: levels,
        suggested: levels,
        current: "",
        searchable: levels.length > SEARCHED,
        onChoose: move,
        onClose,
      });
    }
    if (this.#focusMenu) first.focus();
    this.#focusMenu = false;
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

/** How many items a tree has, at every level. */
function countItems(items: readonly PickerItem[]): number {
  return items.reduce((n, i) => n + 1 + countItems(i.children ?? []), 0);
}
