// An Obsidian view showing one panel: the panel draws into the view's content, its state is saved
// with the workspace, its menu entries go into the view's menu (⋯), its buttons beside that menu,
// its title path into the view's header as a note's folders are, and its title opens its title
// menu. Its navigation goes into Obsidian's history, so the back and forward buttons move between
// tabs and accounts. The scroll position is the view's ephemeral state, which the history keeps
// with each step.

import {
  ItemView,
  Menu,
  Platform,
  setIcon,
  type ViewCreator,
  type ViewStateResult,
  type WorkspaceLeaf,
} from "obsidian";
import { activatable, pressable } from "../ui/dom";
import type { MenuEntry } from "../ui/host";
import type { LedgerPanel } from "../ui/panel";

/** The sections a panel's groups of menu entries go into, in order; more groups share the last. */
const MENU_SECTIONS = ["view", "system"] as const;

/** The same on a phone, where what the page does comes before its tabs. */
const PHONE_MENU_SECTIONS = ["action", ...MENU_SECTIONS] as const;

/**
 * The sections of a menu of the panel's own, such as a button's, which has no entries of
 * Obsidian's: more groups, each set apart, in the order Obsidian sorts these sections.
 */
const OWN_MENU_SECTIONS = ["open", "action", "view", "system"] as const;

/**
 * Adds a panel's entries to a menu. Obsidian sorts a menu by section and draws a separator only
 * between sections; one added with `addSeparator` is dropped. So each group of entries is a
 * section of its own, in the order of the sections of a view's menu: `system` right after `view`.
 */
function addEntries(
  menu: Menu,
  entries: readonly MenuEntry[],
  sections: readonly string[] = MENU_SECTIONS,
): void {
  const groups: (string | undefined)[] = [];
  for (const entry of entries) {
    if (!groups.includes(entry.group)) groups.push(entry.group);
    const section = sections[Math.min(groups.indexOf(entry.group), sections.length - 1)];
    menu.addItem((item) =>
      item
        .setTitle(entryTitle(entry))
        .setIcon(entry.icon ?? null)
        .setChecked(entry.checked)
        .setSection(section ?? "view")
        .onClick(entry.onClick),
    );
  }
}

/** Opens a menu of entries under an element. */
export function showMenuUnder(
  el: HTMLElement,
  entries: readonly MenuEntry[],
  sections: readonly string[] = OWN_MENU_SECTIONS,
): void {
  const menu = new Menu();
  // On a phone, drawn by Obsidian rather than the system, whose menu has plain text alone: a note
  // would run on from its title, at its size.
  if (Platform.isPhone) menu.setUseNativeMenu(false);
  addEntries(menu, entries, sections);
  const rect = el.getBoundingClientRect();
  menu.showAtPosition({ x: rect.left, y: rect.bottom });
}

/**
 * An entry's title, with its note in a span the styles put on a line of its own, smaller and
 * fainter.
 */
function entryTitle(entry: MenuEntry): string | DocumentFragment {
  if (entry.note === undefined) return entry.title;
  const title = createFragment();
  title.append(entry.title, " ");
  title.createSpan({
    cls: entry.inline === true ? "hueke-menu-note is-inline" : "hueke-menu-note",
    text: entry.note,
  });
  return title;
}

/**
 * Creates the views of one kind of panel. Obsidian asks a view for its type inside the `View`
 * constructor, before a subclass has set its fields, so the type is fixed by the class instead
 * of read from the panel.
 */
export function panelViews(
  type: string,
  create: () => LedgerPanel,
  onChange?: () => void,
): ViewCreator {
  class TypedView extends PanelView {
    getViewType(): string {
      return type;
    }
  }
  return (leaf) => new TypedView(leaf, create(), onChange);
}

export abstract class PanelView extends ItemView {
  /** Set while a navigation step is on its way through the leaf, to record it in the history. */
  #navigating = false;
  readonly #onChange: (() => void) | undefined;
  /** The panel's buttons in the view's header, drawn again with it. */
  #actions: HTMLElement[] = [];

  constructor(
    leaf: WorkspaceLeaf,
    readonly panel: LedgerPanel,
    /** Called after the panel's state changed, also by a step of navigation. */
    onChange?: () => void,
  ) {
    super(leaf);
    this.#onChange = onChange;
    // Obsidian records history steps only for views that are meant for navigation.
    this.navigation = panel.navigable;
    panel.onStateChange = () => {
      this.#drawHeader();
      this.app.workspace.requestSaveLayout();
      this.#onChange?.();
    };
    panel.onNavigate = (state) => {
      this.navigate(state);
    };
  }

  /**
   * Shows a new state as one step in the history. The leaf asks the view for its current state
   * before passing on the new one, and records the current one for going back.
   */
  navigate(state: Record<string, unknown>): void {
    this.#navigating = true;
    void this.leaf.setViewState({ type: this.getViewType(), state, active: true });
  }

  getDisplayText(): string {
    return this.panel.title();
  }

  /**
   * Draws the view's header as Obsidian draws a note's: the panel's title path before the title,
   * with the same breadcrumbs and separators, as a note's folders; then the panel's buttons,
   * before the view's menu. Obsidian writes the title only when the view opens, and a note's view
   * writes it again when its file changes; the panel changes its title without that, so the view
   * writes it, and asks the leaf to name its tab again. Neither the header's elements nor
   * `updateHeader` are in the API, so where one is missing that part stays as it was.
   */
  #drawHeader(): void {
    const parentEl = this.containerEl.querySelector(".view-header-title-parent");
    if (parentEl?.instanceOf(HTMLElement)) {
      parentEl.empty();
      for (const part of this.panel.titlePath()) {
        const crumb = parentEl.createSpan({ cls: "view-header-breadcrumb" });
        if (part.icon !== undefined)
          setIcon(crumb.createSpan({ cls: "hueke-crumb-icon" }), part.icon);
        crumb.createSpan({ text: part.text });
        const { onClick, menu: entries } = part;
        if (entries) {
          // A part with a menu opens it under itself.
          crumb.addClass("hueke-title-link");
          activatable(
            crumb,
            () => {
              showMenuUnder(crumb, entries());
            },
            "button",
          );
        } else if (onClick) {
          crumb.addClass("hueke-title-link");
          activatable(crumb, onClick, "button");
        }
        if (part.title !== undefined) crumb.setAttribute("aria-label", part.title);
        parentEl.createSpan({ cls: "view-header-breadcrumb-separator", text: "/" });
      }
    }
    const titleEl = this.containerEl.querySelector(".view-header-title");
    if (titleEl?.instanceOf(HTMLElement)) {
      titleEl.setText(this.getDisplayText());
      const opens = this.panel.titleMenu().length > 0;
      titleEl.toggleClass("hueke-title-menu", opens);
      // Reached with the Tab key only while it opens something.
      titleEl.setAttribute("tabindex", opens ? "0" : "-1");
      if (opens) titleEl.setAttribute("role", "button");
      else titleEl.removeAttribute("role");
    }
    (this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();

    for (const e of this.#actions) e.remove();
    // Each button goes before those already there, so they are added last to first.
    this.#actions = [...this.panel.actions()].reverse().map((entry) => {
      const { menu: entries } = entry;
      const button = this.addAction(entry.icon, entry.title, () => {
        if (entries === undefined) {
          entry.onClick();
          return;
        }
        // A button with a menu opens it under itself.
        showMenuUnder(button, entries());
      });
      button.toggleClass("is-active", entry.checked);
      return button;
    });
  }

  /** Draws the header again, such as after a setting its buttons show changed. */
  refreshHeader(): void {
    this.#drawHeader();
  }

  /** Opens the panel's title menu under the title, if it has one. */
  #openTitleMenu(titleEl: HTMLElement): void {
    const entries = this.panel.titleMenu();
    if (entries.length === 0) return;
    showMenuUnder(titleEl, entries, MENU_SECTIONS);
  }

  override getIcon(): string {
    return this.panel.icon;
  }

  override getState(): Record<string, unknown> {
    return this.panel.getState();
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    if (this.#navigating) {
      result.history = true;
      this.#navigating = false;
    }
    this.panel.setState(state);
    await super.setState(state, result);
    this.#drawHeader();
    this.#onChange?.();
  }

  override getEphemeralState(): Record<string, unknown> {
    return { ...super.getEphemeralState(), scroll: this.panel.scrollPosition() };
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if (typeof state !== "object" || state === null || !("scroll" in state)) return;
    if (typeof state.scroll === "number") this.panel.scrollTo(state.scroll);
  }

  override async onOpen(): Promise<void> {
    // A fixed header goes between the view's header and its content, where Obsidian's own
    // sidebar views (outline, all properties) put their nav-header, so only the content scrolls.
    const header = this.panel.fixedHeader
      ? this.containerEl.insertBefore(createDiv({ cls: "hueke-header" }), this.contentEl)
      : undefined;
    this.register(this.panel.mount(this.contentEl, header));
    const titleEl = this.containerEl.querySelector(".view-header-title");
    if (titleEl?.instanceOf(HTMLElement)) {
      const open = (): void => {
        this.#openTitleMenu(titleEl);
      };
      this.registerDomEvent(titleEl, "click", open);
      pressable(titleEl, open, "button");
    }
    // After the title takes its keys, as drawing says whether it is one to press.
    this.#drawHeader();
    if (header)
      this.register(() => {
        header.remove();
      });
    return Promise.resolve();
  }

  override onPaneMenu(menu: Menu, source: string): void {
    // Left to the system on a phone: its ⋯ button asks for the entries ahead of a press, and a menu
    // Obsidian draws itself would open each time.
    addEntries(menu, this.panel.menu(), Platform.isPhone ? PHONE_MENU_SECTIONS : MENU_SECTIONS);
    super.onPaneMenu(menu, source);
  }
}
