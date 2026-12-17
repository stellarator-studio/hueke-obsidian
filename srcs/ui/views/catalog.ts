// The catalog: what a ledger has, by kind (accounts, entities, tags, commodities, metadata keys,
// breakdown names, files), nested where the kind is nested. A header fixed above the list, like
// that of Obsidian's own sidebar views, has icons as tabs, one kind listed at a time and accounts
// at first, and a search button that shows a search box; a search keeps the entries that match,
// with everything under them and the entries above them, all open. Meant for a sidebar. A click
// on an account opens it in the ledger page's account tab; a click on a file opens it in the
// editor; a click on a commodity opens its dialog over the ledger page; a click on another entry
// opens the query tab with it as the one condition: the catalog is where the ledger's things are
// found, and the condition panel narrows them.
// The catalog has no choice of ledger: it shows the ledger the ledger page shows, so the two stay
// on the same ledger, and the active file's when no page is open.

import { compareText } from "@hueke/hueke";
import { t } from "../../i18n";
import { accountLink, breakdownLink, entityLink, tagLink } from "../host";
import { breakdownNames } from "../../ledger/breakdowns";
import {
  accountsWithoutObligations,
  catalog,
  type AccountNode,
  type CommodityNode,
} from "../../ledger/catalog";
import { fileTree, type FileNode } from "../../ledger/files";
import { placeText } from "../../ledger/place";
import { primaryOfKey, tagList } from "../../ledger/tags";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { twisty } from "./tree";
import { LedgerPanel } from "../panel";
import { drawInSteps } from "./steps";
import { onTyping } from "./pickers/items";
import type { LedgerEntry } from "../../ledger/store";

export const CATALOG_VIEW = "hueke-catalog";

/** The kinds, in the order of their tabs, with the icon of each tab. */
const KINDS = [
  { kind: "accounts", icon: "wallet" },
  { kind: "entities", icon: "users" },
  { kind: "tags", icon: "tag" },
  { kind: "commodities", icon: "coins" },
  { kind: "metadata", icon: "braces" },
  { kind: "breakdowns", icon: "shopping-basket" },
  { kind: "files", icon: "files" },
] as const;
type Kind = (typeof KINDS)[number]["kind"];

/**
 * The depth of the top level, such as account roots or the primary tags' group; it is open at
 * first, and the levels below it closed.
 */
const TOP = 1;

/** How long the search waits after a keystroke before the list follows, in milliseconds. */
const TYPING_PAUSE = 150;

/** How many top-level entries the catalog draws at a time. */
const ROWS_PER_STEP = 100;

export interface Entry {
  /** Unique in the catalog; remembers whether the entry is open. */
  readonly key: string;
  readonly label: string;
  readonly title?: string;
  /** The account type of the marker before the label. */
  readonly marker?: string;
  /** Faint text after the label. */
  readonly note?: string;
  /** Faint text at the end of the row, such as an entity's `@id`; cut short when too long. */
  readonly aside?: string;
  readonly onOpen?: () => void;
  readonly children?: readonly Entry[];
}

export class CatalogView extends LedgerPanel {
  /** Entries the user opened or closed, against the top level being open. */
  #toggled = new Set<string>();
  /** The kind listed. */
  #kind: Kind = "accounts";
  /** The search, while the search box is shown; not saved. */
  #query = "";
  /** Entries the user closed during the current search, which shows every entry open. */
  #closedInSearch = new Set<string>();
  /** How many top-level entries are drawn; another kind or search starts again. */
  #shown = 0;

  readonly type = CATALOG_VIEW;
  readonly icon = "library";
  override readonly fixedHeader = true;

  /** The root last drawn, to skip redrawing when the ledger to show has not moved. */
  #drawn: string | undefined;

  /**
   * The ledger page's ledger, else the active file's, else the first. A ledger saved in the
   * catalog's own state, as by an older version that had a choice, is ignored.
   */
  protected override rootToShow(): string | undefined {
    const { roots } = this.host.store;
    for (const root of [this.host.pageRoot(), this.host.activeRoot()])
      if (root !== undefined && roots.has(root)) return root;
    return roots.keys().next().value;
  }

  /** Redraws only when the ledger to show is not the one drawn. */
  follow(): void {
    if (this.shownRoot() !== this.#drawn) this.refresh();
  }

  title(): string {
    return t("view.catalog");
  }

  protected override viewState(): Record<string, unknown> {
    return { toggled: [...this.#toggled], kind: this.#kind };
  }

  protected override applyState(state: Record<string, unknown>): void {
    const toggled = Array.isArray(state.toggled) ? state.toggled : [];
    this.#toggled = new Set(toggled.filter((x): x is string => typeof x === "string"));
    this.#kind = KINDS.find((k) => k.kind === state.kind)?.kind ?? this.#kind;
  }

  /**
   * The header: the kinds' tabs, then the search button and, while it is on, the search box.
   * The header stays while the body is drawn again, so the focus does too. Like the buttons of
   * Obsidian's own sidebar headers, the tabs are plain buttons, the chosen one pressed; the
   * platform shows the label as the tooltip, so there is no title. Another kind's list starts
   * at the top.
   */
  protected buildControls(el: HTMLElement): void {
    const header = createDiv(el, { cls: "nav-header" });
    const bar = createDiv(header, { cls: "nav-buttons-container" });
    const tabs = KINDS.map((k) => {
      const tab = createEl(bar, "button", {
        cls: "clickable-icon nav-action-button",
        attr: { "aria-label": t(`catalog.${k.kind}`) },
      });
      icon(tab, k.icon);
      tab.addEventListener("click", () => {
        if (k.kind === this.#kind) return;
        this.#kind = k.kind;
        this.#shown = 0;
        show();
        this.refresh();
        this.scrollTo(0);
        this.onStateChange();
      });
      return { kind: k.kind, tab };
    });
    this.#searchBox(header, bar);
    const show = (): void => {
      for (const { kind, tab } of tabs) {
        const on = kind === this.#kind;
        tab.classList.toggle("is-active", on);
        tab.setAttribute("aria-pressed", String(on));
      }
    };
    show();
  }

  protected render(entry: LedgerEntry, el: HTMLElement): void {
    const { root, ledger } = entry;
    this.#drawn = root;
    const c = catalog(ledger);
    createDiv(el, { cls: "hueke-catalog-ledger", text: root }).setAttribute(
      "title",
      t(this.host.pageRoot() === root ? "catalog.ledger.page" : "catalog.ledger.active"),
    );
    const account = (n: AccountNode): Entry => ({
      key: `account:${n.account}`,
      label: n.name,
      title: n.displayName === undefined ? n.account : `${n.account} · ${n.displayName}`,
      marker: n.type ?? "none",
      onOpen: () => {
        this.host.openPage(root, accountLink(n.account));
      },
      children: n.children.map(account),
    });
    // A commodity by the last segment of its code, or by its display name with that segment
    // beside it; a code that is only above other commodities opens nothing.
    const commodity = (n: CommodityNode): Entry => {
      const name = n.commodity?.displayName;
      return {
        key: `commodity:${n.id}`,
        label: name ?? n.name,
        title: name === undefined ? n.id : `${n.id} · ${name}`,
        ...(name !== undefined && { aside: n.name }),
        ...(n.commodity?.item === true && { note: t("catalog.item") }),
        ...(n.commodity && {
          onOpen: () => {
            this.host.openPopup(root, { kind: "commodity", id: n.id });
          },
        }),
        children: n.children.map(commodity),
      };
    };
    // A file by its name, with its path as the title; one that was not loaded opens the
    // `include` line that names it.
    const file = (n: FileNode): Entry => {
      const label = n.path.split("/").pop() ?? n.path;
      if (n.missing)
        return {
          key: `file-missing:${placeText(n.place)}`,
          label,
          title: n.path,
          note: n.group
            ? `${t("catalog.file.group")} · ${t("catalog.file.missing")}`
            : t("catalog.file.missing"),
          onOpen: () => {
            this.host.reveal(n.place);
          },
        };
      return {
        key: `file:${n.path}`,
        label,
        title: n.path,
        ...(n.path === ledger.root && { note: t("catalog.file.root") }),
        ...(n.group && {
          note:
            n.path === ledger.root
              ? `${t("catalog.file.root")} · ${t("catalog.file.group")}`
              : t("catalog.file.group"),
        }),
        aside: `(${String(n.transactions)})`,
        onOpen: () => {
          this.host.reveal({ source: n.path });
        },
        children: n.children.map(file),
      };
    };
    const lists: Readonly<Record<Kind, () => Entry[]>> = {
      // An obligation account without its obligations, whose own names are never shown.
      accounts: () => accountsWithoutObligations(ledger).map(account),
      entities: () =>
        c.entities.map((e) => ({
          key: `entity:${e.id}`,
          label: e.name,
          title: e.id,
          ...(e.name !== e.id && { aside: `@${e.id}` }),
          onOpen: () => {
            this.host.openPage(root, entityLink(e.id));
          },
        })),
      // Only the tags that group records: plain tags, of the scope `tag`, and a group ledger's
      // `shared:<name>`; other scopes, such as refunds, are not groups to browse here. A primary
      // tag is the tag of its key, marked; it opens the same.
      tags: () =>
        tagList(ledger)
          .filter((x) => primaryOfKey(x.key) !== undefined)
          .sort((a, b) => compareText(a.text, b.text))
          .map((x) => ({
            key: `tag:${x.key}`,
            label: x.text,
            title: x.primary ? `#${x.key} ^${primaryOfKey(x.key) ?? ""}` : `#${x.key}`,
            ...(x.primary && { note: t("tag.primary") }),
            onOpen: () => {
              this.host.openPage(root, tagLink(x.key));
            },
          })),
      // Metadata keys are only listed, with how often each is written; nothing opens them yet.
      metadata: () =>
        c.metadata.map((m) => ({
          key: `meta:${m.key}`,
          label: m.key,
          aside: `(${String(m.count)})`,
        })),
      // Each name with how many lines have it; it opens the query on its lines.
      breakdowns: () =>
        breakdownNames(ledger).map((x) => ({
          key: `breakdown:${x.name}`,
          label: x.name,
          aside: `(${String(x.count)})`,
          onOpen: () => {
            this.host.openPage(root, breakdownLink(x.name));
          },
        })),
      commodities: () => c.commodityTree.map(commodity),
      files: () => fileTree(ledger).map(file),
    };
    const all = lists[this.#kind]();
    if (all.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("catalog.none") });
      return;
    }
    const entries = searchEntries(all, this.#query);
    if (entries.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("catalog.search.none") });
      return;
    }
    const tree = createDiv(el, { cls: "hueke-tree hueke-catalog" });
    // Hundreds of entries, such as entities, are drawn a step at a time.
    drawInSteps(
      tree,
      entries,
      (e) => {
        this.#entry(tree, e, TOP);
      },
      {
        shown: this.#shown,
        onShown: (count) => {
          this.#shown = count;
        },
        step: ROWS_PER_STEP,
        more: (left) => t("list.more", { count: left }),
      },
    );
  }

  /**
   * The search button, and the search box it shows under the buttons, as Obsidian's own sidebar
   * views have. Hiding the box drops the search; Escape in the box hides it.
   */
  #searchBox(header: HTMLElement, bar: HTMLElement): void {
    const button = createEl(bar, "button", {
      cls: "clickable-icon nav-action-button",
      attr: { "aria-label": t("catalog.search.show") },
    });
    icon(button, "search");
    let box: HTMLElement | undefined;
    /** Drops a search waiting for typing to pause; set with the search box. */
    let stopTyping = (): void => {};
    const search = (query: string): void => {
      stopTyping();
      // Spaces around the search do not count, so a search of spaces is none.
      this.#query = query.trim();
      this.#closedInSearch.clear();
      this.#shown = 0;
      this.refresh();
      this.scrollTo(0);
    };
    const hide = (): void => {
      box?.remove();
      box = undefined;
      button.classList.remove("is-active");
      button.setAttribute("aria-pressed", "false");
      search("");
      button.focus();
    };
    const show = (focus: boolean): void => {
      box = createDiv(header, { cls: "search-input-container hueke-catalog-search" });
      const input = createEl(box, "input", {
        attr: { type: "search", enterkeyhint: "search", placeholder: t("picker.search") },
      });
      input.value = this.#query;
      const clearButton = createDiv(box, {
        cls: "search-input-clear-button",
        attr: { "aria-label": t("catalog.search.clear") },
      });
      clearButton.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      clearButton.addEventListener("click", () => {
        input.value = "";
        search("");
        input.focus();
      });
      // While typing, the list follows after a short pause, as Obsidian's own search boxes do.
      stopTyping = onTyping(
        input,
        () => {
          search(input.value);
        },
        TYPING_PAUSE,
      );
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.isComposing) return;
        e.preventDefault();
        hide();
      });
      button.classList.add("is-active");
      button.setAttribute("aria-pressed", "true");
      if (focus) input.focus();
    };
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (box) hide();
      else show(true);
    });
    // Built again with a search on, such as after the state was set: the box stays.
    if (this.#query !== "") show(false);
  }

  #entry(el: HTMLElement, e: Entry, depth: number): void {
    const wrap = createDiv(el, { cls: "hueke-tree-node" });
    const row = createDiv(wrap, {
      cls: `hueke-tree-row hueke-depth-${String(Math.min(depth, 4))}${
        depth === TOP && (e.children?.length ?? 0) > 0 ? " hueke-catalog-group" : ""
      }`,
    });
    const arrow = createSpan(row, { cls: "hueke-tree-twisty" });
    const label = createDiv(row, { cls: "hueke-tree-label" });
    if (e.marker !== undefined)
      createSpan(label, { cls: `hueke-tree-marker hueke-type-${e.marker}` });
    const name = createSpan(label, {
      cls: e.onOpen ? "hueke-tree-name hueke-link" : "hueke-tree-name",
      text: e.label,
    });
    if (e.title !== undefined) name.setAttribute("title", e.title);
    // The whole row is what is clicked, not only the name: it opens the entry, or, for a group
    // without a page of its own, opens and closes it.
    const open = e.onOpen;
    if (open) {
      row.classList.add("is-clickable");
      activatable(row, open);
    }
    if (e.note !== undefined) createSpan(label, { cls: "hueke-catalog-note", text: e.note });
    if (e.aside !== undefined)
      createSpan(row, { cls: "hueke-catalog-aside", text: e.aside, attr: { title: e.aside } });
    const children = e.children ?? [];
    if (children.length === 0) return;

    let list: HTMLElement | undefined;
    // A group without a page of its own opens and closes from its row.
    const drawTwisty = twisty(arrow, e.onOpen ? undefined : row);
    const show = (): void => {
      // A search shows every entry open, but for those closed during it.
      const open =
        this.#query === ""
          ? depth <= TOP !== this.#toggled.has(e.key)
          : !this.#closedInSearch.has(e.key);
      drawTwisty(open);
      if (open && !list) {
        list = createDiv(wrap, { cls: "hueke-tree-children" });
        for (const c of children) this.#entry(list, c, depth + 1);
      } else if (!open && list) {
        list.remove();
        list = undefined;
      }
    };
    const toggle = (): void => {
      const toggled = this.#query === "" ? this.#toggled : this.#closedInSearch;
      if (toggled.has(e.key)) toggled.delete(e.key);
      else toggled.add(e.key);
      show();
      if (this.#query === "") this.onStateChange();
    };
    arrow.classList.add("hueke-tree-toggle");
    arrow.addEventListener("click", (ev) => {
      // The row would act on the click too.
      ev.stopPropagation();
      toggle();
    });
    if (!e.onOpen) {
      row.classList.add("is-clickable", "hueke-catalog-toggle");
      activatable(row, toggle);
    }
    show();
  }
}

/**
 * The entries a search keeps: those whose label or title has the search in it, ignoring case,
 * with everything under them, and the entries above them, with only what leads to a match. An
 * empty search keeps every entry.
 */
export function searchEntries(entries: readonly Entry[], query: string): Entry[] {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return [...entries];
  const matches = (e: Entry): boolean =>
    e.label.toLocaleLowerCase().includes(q) || (e.title?.toLocaleLowerCase().includes(q) ?? false);
  const keep = (e: Entry): Entry | undefined => {
    if (matches(e)) return e;
    const children = (e.children ?? []).flatMap((c) => keep(c) ?? []);
    return children.length === 0 ? undefined : { ...e, children };
  };
  return entries.flatMap((e) => keep(e) ?? []);
}
