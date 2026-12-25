// A collapsible account tree: each account with its total, a marker in the color of its account
// type, guide lines between levels, laid out as Obsidian's own trees (the file explorer, the
// outline). Built from divs rather than a table so it fits narrow screens.
// Opening or closing an account draws or removes only its children, not the whole view.
// The arrow that opens and closes a row, `twisty`, is shared with the other trees: the catalog,
// the obligations and the pickers.

import type { AccountTreeRow, AccountType, Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import type { Presenter } from "../../ledger/display";
import { accountType, buildTree, onlyCommodity, type TreeNode } from "../../ledger/tree";
import { activatable, createDiv, createSpan } from "../dom";
import { amountText } from "./controls";
import { icon } from "../icons";

/** Levels of an account tree open at first. */
export const OPEN_DEPTH = 2;

interface TreeOptions {
  readonly ledger: Hueke;
  readonly show: Presenter;
  /** Levels open at first; deeper accounts start collapsed. */
  readonly openDepth: number;
  /** Accounts the user opened or closed, against `openDepth`; kept by the view across redraws. */
  readonly toggled: Set<string>;
  readonly onOpen: (account: string) => void;
}

interface Drawing extends TreeOptions {
  readonly type: AccountType | undefined;
}

/**
 * Makes `el` the arrow of a row that opens and closes, and returns what draws it open (pointing
 * down) or closed (turned to the side, by the styles). `owner`, the focusable element that opens
 * and closes the row from the keyboard, if there is one, carries `aria-expanded`.
 */
export function twisty(el: HTMLElement, owner?: HTMLElement): (open: boolean) => void {
  icon(el, "chevron-down");
  return (open) => {
    el.classList.toggle("hueke-collapsed", !open);
    owner?.setAttribute("aria-expanded", String(open));
  };
}

/** On a row that opens and closes, right opens it and left closes it, as in the pickers' trees. */
export function foldKeys(row: HTMLElement, isOpen: () => boolean, toggle: () => void): void {
  row.addEventListener("keydown", (e) => {
    if (e.target !== row || e.key !== (isOpen() ? "ArrowLeft" : "ArrowRight")) return;
    e.preventDefault();
    toggle();
  });
}

/**
 * The items of a tree a search keeps: those `found` finds with everything under them, and those
 * above them with only what leads to one.
 */
export function keepFound<T extends { readonly children?: readonly T[] }>(
  items: readonly T[],
  found: (item: T) => boolean,
): T[] {
  return items.flatMap((item) => {
    if (found(item)) return [item];
    const children = keepFound(item.children ?? [], found);
    return children.length === 0 ? [] : [{ ...item, children }];
  });
}

/**
 * Balance rows as a tree, in the `commodities` given only, all when none; when nothing is left,
 * that no postings match.
 */
export function balanceTree(
  el: HTMLElement,
  rows: readonly AccountTreeRow[],
  commodities: readonly string[],
  o: TreeOptions,
): void {
  const all = buildTree(o.ledger, rows);
  const tree = commodities.length === 0 ? all : onlyCommodity(all, commodities);
  if (tree.length === 0) createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
  else treeView(el, tree, o);
}

function treeView(el: HTMLElement, nodes: readonly TreeNode[], o: TreeOptions): void {
  const tree = createDiv(el, { cls: "hueke-tree" });
  for (const root of nodes) node(tree, root, { ...o, type: accountType(o.ledger, root.account) });
}

function node(el: HTMLElement, n: TreeNode, d: Drawing): void {
  const wrap = createDiv(el, { cls: "hueke-tree-node" });
  const row = createDiv(wrap, {
    cls: `hueke-tree-row hueke-depth-${String(Math.min(n.depth, 4))}`,
  });
  const arrow = createSpan(row, { cls: "hueke-tree-twisty" });
  const label = createDiv(row, { cls: "hueke-tree-label" });
  createSpan(label, { cls: `hueke-tree-marker hueke-type-${d.type ?? "none"}` });
  const name = createSpan(label, { cls: "hueke-tree-name hueke-link", text: n.name });
  name.setAttribute("title", n.account);
  activatable(name, () => {
    d.onOpen(n.account);
  });
  const figures = createDiv(row, { cls: "hueke-tree-amounts" });
  for (const a of n.total) amountText(figures, d.show, a, n.account, { tag: "div" });
  if (n.children.length === 0) return;

  let children: HTMLElement | undefined;
  const drawTwisty = twisty(arrow, name);
  const isOpen = (): boolean => n.depth <= d.openDepth !== d.toggled.has(n.account);
  const show = (): void => {
    const open = isOpen();
    drawTwisty(open);
    if (open && !children) {
      children = createDiv(wrap, { cls: "hueke-tree-children" });
      for (const c of n.children) node(children, c, d);
    } else if (!open && children) {
      children.remove();
      children = undefined;
    }
  };
  const toggle = (): void => {
    if (d.toggled.has(n.account)) d.toggled.delete(n.account);
    else d.toggled.add(n.account);
    show();
  };
  arrow.classList.add("hueke-tree-toggle");
  arrow.addEventListener("click", (e) => {
    e.stopPropagation();
    toggle();
  });
  foldKeys(name, isOpen, toggle);
  show();
}
