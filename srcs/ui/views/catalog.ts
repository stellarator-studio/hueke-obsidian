// The catalog: what a ledger has, by kind (accounts, entities, tags, commodities, metadata keys,
// breakdown names, files), nested where the kind is nested, and a search of the files' text. A
// header fixed above the list, like that of Obsidian's own sidebar views, has icons as tabs, one
// kind listed at a time and accounts at first, and a search button that shows a search box; a
// search keeps the entries that match, with everything under them and the entries above them, all
// open, and offers to search the text instead. Where the platform has a sidebar's menu in a bar of
// its own, as Obsidian's mobile app does, the kinds and the search are in that menu instead of the
// header, and the kind listed is named above the list. Meant for a sidebar. A click on an account
// opens it in the ledger page's account tab; a click on a file, or on a line the text search found,
// opens it in the editor; a click on a commodity or a metadata key opens its dialog over the
// ledger page; a click on another entry opens the query tab with it as the one condition: the
// catalog is where the ledger's things are found, and the condition panel narrows them.
// The catalog has no choice of ledger: it shows the ledger the ledger page shows, so the two stay
// on the same ledger, and the active file's when no page is open.

import { compareText } from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import {
  accountLink,
  breakdownLink,
  entityLink,
  tagLink,
  type MenuItem,
  type PopupLink,
} from "../host";
import { breakdownNames } from "../../ledger/breakdowns";
import {
  accountsWithoutObligations,
  catalog,
  type AccountNode,
  type CommodityNode,
} from "../../ledger/catalog";
import { fileTree, type FileNode } from "../../ledger/files";
import type { ListedName } from "../../ledger/format";
import { placeText } from "../../ledger/place";
import { primaryOfKey, tagList } from "../../ledger/tags";
import { searchText, type FileHits } from "../../ledger/text-search";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { keepFound, twisty, foldKeys } from "./tree";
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
  { kind: "text", icon: "text-search" },
] as const;
type Kind = (typeof KINDS)[number]["kind"];

/** The kinds that can be declared from here, each with its form. */
const NEW: Readonly<
  Partial<Record<Kind, { readonly text: MessageKey; readonly link: PopupLink }>>
> = {
  accounts: { text: "accountForm.new", link: { kind: "accountForm", seed: {} } },
  entities: { text: "declare.entity", link: { kind: "declareForm", seed: { kind: "entity" } } },
  commodities: {
    text: "declare.commodity",
    link: { kind: "declareForm", seed: { kind: "commodity" } },
  },
  metadata: { text: "declare.metadata", link: { kind: "declareForm", seed: { kind: "metadata" } } },
};

/**
 * The depth of the top level, such as account roots or the primary tags' group; it is open at
 * first, and the levels below it closed.
 */
const TOP = 1;

/** How long the search waits after a keystroke before the list follows, in milliseconds. */
const TYPING_PAUSE = 150;

/** How many rows the catalog draws at a time: top-level entries, or the text search's rows. */
const ROWS_PER_STEP = 100;

export interface Entry {
  /** Unique in the catalog; remembers whether the entry is open. */
  readonly key: string;
  readonly label: string;
  readonly title?: string;
  /** Other names a search finds it by, not shown, such as a commodity's aliases. */
  readonly aliases?: readonly string[];
  /** The account type of the marker before the label. */
  readonly marker?: string;
  /** Faint text after the label. */
  readonly note?: string;
  /** Faint text at the end of the row, such as an entity's `@id`; cut short when too long. */
  readonly aside?: string;
  /** Faint text before the label, such as a line's number. */
  readonly lead?: string;
  /** Parts of the label marked as matching a search, as start and end offsets, in order. */
  readonly marks?: readonly (readonly [number, number])[];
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
  /** How many of those rows are drawn; another kind or search starts again. */
  #shown = 0;
  /** Shows the tabs with the kind listed chosen; set with the header. */
  #showTabs = (): void => {};
  /**
   * Shows the search box, or keeps it, and puts the cursor in it, its text chosen when `select`;
   * set with the header.
   */
  #openSearch = (_select: boolean): void => {};
  /** Shows the search box, or hides it and drops the search; set with the header. */
  #toggleSearch = (): void => {};
  /** Whether the search box is shown. */
  #searching = false;

  readonly type = CATALOG_VIEW;
  readonly icon = "library";
  override readonly fixedHeader = true;

  /** The root last drawn, to skip redrawing when the ledger to show has not moved. */
  #drawn: string | undefined;

  /**
   * The ledger page's ledger, else the active file's, else none. A ledger saved in the
   * catalog's own state, as by an older version that had a choice, is ignored.
   */
  protected override rootToShow(): string | undefined {
    const { roots } = this.host.store;
    for (const root of [this.host.pageRoot(), this.host.activeRoot()])
      if (root !== undefined && roots.has(root)) return root;
    return undefined;
  }

  /** Redraws only when the ledger to show is not the one drawn. */
  follow(): void {
    if (this.shownRoot() !== this.#drawn) this.refresh();
  }

  title(): string {
    return t("view.catalog");
  }

  /** The kinds and the search, where the header has no buttons for them. */
  override menu(): readonly MenuItem[] {
    if (!this.host.sidebarMenu) return [];
    return [
      ...KINDS.map((k) => ({
        title: t(`catalog.${k.kind}`),
        icon: k.icon,
        checked: k.kind === this.#kind,
        onClick: () => {
          this.#choose(k.kind);
        },
        group: "kind",
      })),
      {
        title: t("catalog.search.show"),
        icon: "search",
        checked: this.#searching,
        onClick: () => {
          this.#toggleSearch();
        },
        group: "search",
      },
    ];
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
   * at the top. Where the menu has them, the header is the search box alone.
   */
  protected buildControls(el: HTMLElement): void {
    const header = createDiv(el, { cls: "nav-header" });
    if (this.host.sidebarMenu) {
      this.#searchBox(header);
      return;
    }
    const bar = createDiv(header, { cls: "nav-buttons-container" });
    const tabs = KINDS.map((k) => {
      const tab = createEl(bar, "button", {
        cls: "clickable-icon nav-action-button",
        attr: { "aria-label": t(`catalog.${k.kind}`) },
      });
      icon(tab, k.icon);
      tab.addEventListener("click", () => {
        this.#choose(k.kind);
      });
      return { kind: k.kind, tab };
    });
    this.#showTabs = (): void => {
      for (const { kind, tab } of tabs) {
        const on = kind === this.#kind;
        tab.classList.toggle("is-active", on);
        tab.setAttribute("aria-pressed", String(on));
      }
    };
    this.#searchBox(header, bar);
    this.#showTabs();
  }

  /**
   * Lists a kind, from the top. The text search has nothing to list without a search, so choosing
   * it, even again, shows the search box with the cursor in it.
   */
  #choose(kind: Kind): void {
    if (kind === "text") this.#openSearch(false);
    if (kind === this.#kind) return;
    this.#kind = kind;
    this.#shown = 0;
    this.#showTabs();
    this.refresh();
    this.scrollTo(0);
    this.onStateChange();
  }

  /**
   * Lists the text search, with the search box shown, the cursor in it and its text chosen, so
   * that typing starts another search.
   */
  searchText(): void {
    this.#choose("text");
    this.#openSearch(true);
  }

  protected render(entry: LedgerEntry, el: HTMLElement): void {
    const { root, ledger } = entry;
    this.#drawn = root;
    const c = catalog(ledger);
    // Without the tabs, the kind listed is named before the ledger.
    createDiv(el, {
      cls: "hueke-catalog-ledger",
      text: this.host.sidebarMenu ? `${t(`catalog.${this.#kind}`)} · ${root}` : root,
    }).setAttribute(
      "title",
      t(this.host.pageRoot() === root ? "catalog.ledger.page" : "catalog.ledger.active"),
    );
    // An account or a commodity by its display name with the last segment of its ID beside it, or
    // by the segment alone.
    const listed = (n: ListedName): Pick<Entry, "label" | "title" | "aside"> => ({
      label: n.label,
      title: n.title,
      ...(n.written !== undefined && { aside: n.written }),
    });
    const account = (n: AccountNode): Entry => ({
      key: `account:${n.account}`,
      ...listed(n),
      marker: n.type ?? "none",
      onOpen: () => {
        this.host.openPage(root, accountLink(n.account));
      },
      children: n.children.map(account),
    });
    // A code that is only above other commodities opens nothing.
    const commodity = (n: CommodityNode): Entry => ({
      key: `commodity:${n.id}`,
      ...listed(n),
      ...(n.commodity?.item === true && { note: t("catalog.item") }),
      ...(n.commodity && {
        aliases: n.commodity.aliases,
        onOpen: () => {
          this.host.openPopup(root, { kind: "commodity", id: n.id });
        },
      }),
      children: n.children.map(commodity),
    });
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
    const lists: Readonly<Record<Exclude<Kind, "text">, () => Entry[]>> = {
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
      // Each key with how often it is written.
      metadata: () =>
        c.metadata.map((m) => ({
          key: `meta:${m.key}`,
          label: m.displayName ?? m.key,
          title: m.key,
          aside: `${m.displayName === undefined ? "" : `${m.key} `}(${String(m.count)})`,
          onOpen: () => {
            this.host.openPopup(root, { kind: "metadata", key: m.key });
          },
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
    if (this.#kind === "text") {
      this.#drawText(el, searchText(ledger, this.#query));
      return;
    }
    // First, so a long list need not be gone through for it; while searching, the list holds only
    // what matches.
    const add = this.#query === "" ? NEW[this.#kind] : undefined;
    if (add) {
      const row = createDiv(el, {
        cls: "hueke-tree-row is-clickable hueke-catalog-new",
      });
      icon(createSpan(row, { cls: "hueke-catalog-text-search-icon" }), "plus");
      createDiv(row, { cls: "hueke-tree-label", text: t(add.text) });
      activatable(row, () => {
        this.host.openPopup(root, add.link);
      });
    }
    const all = lists[this.#kind]();
    const entries = searchEntries(all, this.#query);
    if (all.length === 0 || entries.length === 0)
      createDiv(el, {
        cls: "hueke-empty",
        text: t(all.length === 0 ? "catalog.none" : "catalog.search.none"),
      });
    else
      this.#drawRows(
        el,
        entries.map((e) => [e, TOP] as const),
      );
    // What is searched for may also be in the ledger's text.
    if (this.#query !== "") {
      const row = createDiv(el, {
        cls: "hueke-tree-row is-clickable hueke-catalog-text-search",
      });
      icon(createSpan(row, { cls: "hueke-catalog-text-search-icon" }), "text-search");
      createDiv(row, {
        cls: "hueke-tree-label",
        text: t("catalog.text.search", { query: this.#query }),
      });
      activatable(row, () => {
        this.#choose("text");
      });
    }
  }

  /**
   * What the text search found: each file, by its name with its path as the title and how many
   * lines it has with the search in them, then those lines, each by its number and its text with
   * the matches marked. A click on a file opens it, and on a line, the file at the first match.
   */
  #drawText(el: HTMLElement, files: readonly FileHits[]): void {
    if (this.#query === "" || files.length === 0) {
      createDiv(el, {
        cls: "hueke-empty",
        text: t(this.#query === "" ? "catalog.text.hint" : "catalog.search.none"),
      });
      return;
    }
    const rows = files.flatMap(({ path, hits }) => [
      [
        {
          key: `text-file:${path}`,
          label: path.split("/").pop() ?? path,
          title: path,
          aside: `(${String(hits.length)})`,
          onOpen: () => {
            this.host.reveal({ source: path });
          },
        },
        TOP,
      ] as const,
      ...hits.map(
        (h) =>
          [
            {
              key: `text-line:${path}:${String(h.line)}`,
              label: h.text,
              title: `${path}:${String(h.line)}`,
              lead: String(h.line),
              marks: h.marks,
              onOpen: () => {
                this.host.reveal({ source: path, line: h.line, column: h.column });
              },
            },
            TOP + 1,
          ] as const,
      ),
    ]);
    this.#drawRows(el, rows, "hueke-catalog-text");
  }

  /** Rows, each entry at its depth, drawn a step at a time. */
  #drawRows(el: HTMLElement, rows: readonly (readonly [Entry, number])[], cls = ""): void {
    const tree = createDiv(el, { cls: `hueke-tree hueke-catalog ${cls}`.trim() });
    // Hundreds of entries, such as entities, are drawn a step at a time.
    drawInSteps(
      tree,
      rows,
      ([e, depth]) => {
        this.#entry(tree, e, depth);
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
   * views have. Hiding the box drops the search; Escape in the box hides it. Without a bar for the
   * button, the menu shows and hides the box.
   */
  #searchBox(header: HTMLElement, bar?: HTMLElement): void {
    const button =
      bar &&
      createEl(bar, "button", {
        cls: "clickable-icon nav-action-button",
        attr: { "aria-label": t("catalog.search.show") },
      });
    if (button) icon(button, "search");
    const mark = (on: boolean): void => {
      this.#searching = on;
      button?.classList.toggle("is-active", on);
      button?.setAttribute("aria-pressed", String(on));
    };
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
    /** The search box's field, while the box is shown. */
    let input: HTMLInputElement | undefined;
    const hide = (): void => {
      box?.remove();
      box = undefined;
      input = undefined;
      mark(false);
      search("");
      button?.focus();
    };
    const show = (focus: boolean): void => {
      box = createDiv(header, { cls: "search-input-container hueke-catalog-search" });
      const field = createEl(box, "input", {
        attr: { type: "search", enterkeyhint: "search", placeholder: t("picker.search") },
      });
      input = field;
      field.value = this.#query;
      const clearButton = createDiv(box, {
        cls: "search-input-clear-button",
        attr: { "aria-label": t("catalog.search.clear") },
      });
      clearButton.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      clearButton.addEventListener("click", () => {
        field.value = "";
        search("");
        field.focus();
      });
      // While typing, the list follows after a short pause, as Obsidian's own search boxes do.
      stopTyping = onTyping(
        field,
        () => {
          search(field.value);
        },
        TYPING_PAUSE,
      );
      field.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || e.isComposing) return;
        e.preventDefault();
        hide();
      });
      mark(true);
      if (focus) field.focus();
    };
    mark(false);
    this.#toggleSearch = (): void => {
      if (box) hide();
      else show(true);
    };
    button?.addEventListener("click", this.#toggleSearch);
    this.#openSearch = (select) => {
      if (!input) show(true);
      input?.focus();
      if (select) input?.select();
    };
    // Built again with a search on, such as after the state was set, the box stays; the text
    // search has it at all times, but for being hidden on purpose.
    if (this.#query !== "" || this.#kind === "text") show(false);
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
    if (e.lead !== undefined) createSpan(label, { cls: "hueke-catalog-lead", text: e.lead });
    const name = createSpan(label, {
      cls: e.onOpen ? "hueke-tree-name hueke-link" : "hueke-tree-name",
    });
    // The label, with the parts that match a search marked.
    let at = 0;
    for (const [start, end] of e.marks ?? []) {
      if (start > at) name.append(e.label.slice(at, start));
      createEl(name, "mark", { text: e.label.slice(start, end) });
      at = end;
    }
    if (at < e.label.length) name.append(e.label.slice(at));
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
    const drawTwisty = twisty(arrow, row);
    // A search shows every entry open, but for those closed during it.
    const isOpen = (): boolean =>
      this.#query === ""
        ? depth <= TOP !== this.#toggled.has(e.key)
        : !this.#closedInSearch.has(e.key);
    const show = (): void => {
      const open = isOpen();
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
    foldKeys(row, isOpen, toggle);
    // A group without a page of its own opens and closes from its row.
    if (!e.onOpen) {
      row.classList.add("is-clickable", "hueke-catalog-toggle");
      activatable(row, toggle);
    }
    show();
  }
}

/**
 * The entries a search keeps: those whose label, title or an alias has the search in it, ignoring
 * case, with everything under them, and the entries above them, with only what leads to a match.
 * An empty search keeps every entry.
 */
export function searchEntries(entries: readonly Entry[], query: string): Entry[] {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return [...entries];
  return keepFound(entries, (e) =>
    [e.label, e.title ?? "", ...(e.aliases ?? [])].some((x) => x.toLocaleLowerCase().includes(q)),
  );
}
