// The Hueke plugin: finds and loads the ledgers in the vault, keeps them current, and opens the
// views. The views themselves are the platform-free panels of `srcs/ui/`; this file gives them
// the vault, the workspace and Obsidian's icons.

import type { EditorView } from "@codemirror/view";
import {
  addIcon,
  editorInfoField,
  FileView,
  getLanguage,
  MarkdownView,
  normalizePath,
  Notice,
  Platform,
  Plugin,
  requireApiVersion,
  setIcon,
  TFile,
  type TAbstractFile,
  type WorkspaceLeaf,
} from "obsidian";
import { chooseLanguage, setPlatformLanguage, t, type MessageKey } from "../i18n";
import { applyPatches } from "../ledger/patch";
import type { FileEdit } from "../ledger/write";
import type { Place } from "../ledger/place";
import { activatable } from "../ui/dom";
import { ledgerEditor } from "../ui/editor";
import type { Host, PageLink, PopupLink } from "../ui/host";
import { ICON, ICON_SVG } from "../ui/icon";
import { setIconDrawer } from "../ui/icons";
import { isLedgerPath, LedgerStore } from "../ledger/store";
import { deviceSettingsFrom, renamedPaths, savedApart } from "../ui/settings";
import { CATALOG_VIEW, CatalogView } from "../ui/views/catalog";
import { ModuleReader } from "../ui/views/module";
import { openNewLedger } from "../ui/views/new-ledger";
import { ICONS, LEDGER_VIEW, LedgerPage, pageState, savedLedger } from "../ui/views/page";
import { writeAgentFiles } from "./agents";
import { openDialog } from "./dialog";
import { hideTooltip, showTooltip } from "./tooltip";
import { DEFAULT_SETTINGS, HuekeSettingTab, settingsFrom, type HuekeSettings } from "./settings";
import { panelViews, PanelView, showMenuUnder } from "./view";

/** How long the notice of a write, with its undo button, stays, in milliseconds. */
const UNDO_NOTICE_MS = 10_000;

/** The key of the device's own settings in the storage Obsidian keeps for the vault on it. */
const DEVICE_KEY = "hueke-device";

/** The class of the button added to Obsidian's empty tabs. */
const NEW_TAB_ACTION = "hueke-new-tab";

export default class HuekePlugin extends Plugin {
  override settings: HuekeSettings = DEFAULT_SETTINGS;
  store!: LedgerStore;
  /** What the panels get from the plugin. */
  host!: Host;
  #status!: HTMLElement;
  /** The last .hueke file opened in an editor; views follow its ledger by default. */
  #lastFile: string | undefined;
  /**
   * The dashboard button in the header of editors showing a root. Obsidian does not remove a
   * header button when its plugin unloads, so they are kept here to be removed then; otherwise
   * disabling and enabling the plugin, as an update does, left a second button.
   */
  readonly #actions = new Map<MarkdownView, HTMLElement>();
  /** The reading view drawn in each editor showing a .hueke file in reading mode. */
  readonly #readers = new Map<MarkdownView, MountedReader>();
  /** The file each editor showed when its opening mode was last applied. */
  readonly #opened = new WeakMap<MarkdownView, string>();

  override async onload(): Promise<void> {
    // The interface language comes before anything is named, such as the commands.
    setPlatformLanguage(getLanguage());
    this.settings = await this.#savedSettings();
    chooseLanguage(this.settings.language);
    addIcon(ICON, ICON_SVG);
    setIconDrawer(setIcon);
    const { vault } = this.app;
    this.store = new LedgerStore(
      {
        list: () => vault.getFiles().map((f) => f.path),
        read: async (path) => {
          const file = vault.getFileByPath(path);
          return file ? await vault.cachedRead(file) : undefined;
        },
      },
      () => this.settings,
    );
    this.host = {
      store: this.store,
      phone: Platform.isPhone,
      sidebarMenu: Platform.isMobile && requireApiVersion("1.16.0"),
      settings: () => this.settings,
      update: (change, reload) => this.update(change, reload),
      activeRoot: () => this.activeRoot(),
      pageRoot: () => this.#pageRoot(),
      reveal: (place) => void this.reveal(place),
      hasFile: (path) => this.app.vault.getFileByPath(path) !== null,
      openFile: (path) => void this.#openFile(path),
      documents: () =>
        this.app.vault
          .getFiles()
          .filter((f) => !isLedgerPath(f.path))
          .sort((a, b) => b.stat.mtime - a.stat.mtime)
          .map((f) => f.path),
      openPage: (root, link) => void this.openView(LEDGER_VIEW, pageState(root, link)),
      openPopup: (root, link) => void this.#openPopup(root, link),
      openCatalog: () => void this.openCatalog(),
      openSettings: () => {
        this.#openSettings();
      },
      showMenu: (entries, at) => {
        showMenuUnder(at, entries);
      },
      showTooltip,
      openDialog: (dialog) => openDialog(this.app, dialog),
      applyEdits: (edits, done) => this.#applyEdits(edits, done),
      createFile: (path, text) => this.#createFile(path, text),
    };

    // Before the views, which tell it of the ledger chosen in them.
    this.#status = this.addStatusBarItem();
    this.#status.addClass("hueke-status", "mod-clickable");
    this.registerDomEvent(this.#status, "click", () => {
      // The problems it tells of, unless the page shows a ledger of its own.
      const root = this.#pageRoot() === undefined ? this.activeRoot() : undefined;
      void this.openView(LEDGER_VIEW, pageState(root, { tab: "diagnostics" }));
    });

    this.registerView(
      LEDGER_VIEW,
      // The catalog follows the ledger page's ledger, so a change there redraws it.
      panelViews(
        LEDGER_VIEW,
        () => new LedgerPage(this.host),
        () => {
          this.#refreshCatalog();
          this.#showStatus();
        },
      ),
    );
    // Each command has an icon, for a phone's toolbar and navigation bar, where it is a button.
    // The id is from when the page was called the dashboard; it stays so hotkeys still work.
    this.addCommand({
      id: "open-dashboard",
      name: t("command.page"),
      icon: ICON,
      callback: () => void this.openView(LEDGER_VIEW),
    });
    // A command for each tab of the page, in the menu's order, so each can have a hotkey. The
    // ids of the tabs that were views of their own once stay as they were; the custom reports are
    // now a view of the overview, and the obligations one of the reconcile tab.
    const tabs: readonly (readonly [string, PageLink, MessageKey, icon?: string])[] = [
      ["calendar", { tab: "calendar" }, "command.calendar"],
      ["reconcile", { tab: "reconcile" }, "command.reconcile"],
      ["flow", { tab: "flow" }, "command.flow"],
      ["reports", { tab: "flow", view: "reports" }, "command.reports", "table"],
      ["planning", { tab: "planning" }, "command.planning"],
      ["account", { tab: "account" }, "command.account"],
      ["obligations", { tab: "reconcile", view: "obligations" }, "command.obligations", "receipt"],
      ["query", { tab: "query" }, "command.query"],
      ["diagnostics", { tab: "diagnostics" }, "command.diagnostics"],
    ];
    for (const [id, link, name, icon] of tabs)
      this.addCommand({
        id: `open-${id}`,
        name: t(name),
        icon: icon ?? ICONS[link.tab],
        callback: () => {
          this.#openTab(link);
        },
      });
    // The catalog belongs in a sidebar: it opens in the right one, and stays wherever the user
    // moves it.
    this.registerView(
      CATALOG_VIEW,
      panelViews(CATALOG_VIEW, () => new CatalogView(this.host)),
    );
    this.addCommand({
      id: "open-catalog",
      name: t("command.catalog"),
      icon: "library",
      callback: () => void this.openCatalog(),
    });
    this.addCommand({
      id: "search-text",
      name: t("command.searchText"),
      icon: "text-search",
      callback: () => void this.searchText(),
    });
    // The page keeps the ledger chosen in it; a new one has none chosen.
    this.addRibbonIcon(ICON, t("open.page"), () => {
      void this.openView(LEDGER_VIEW);
    });
    // A new transaction is written in the page's ledger, so the page does not change ledger;
    // without one chosen there, in the active file's.
    this.addCommand({
      id: "new-transaction",
      name: t("command.newTransaction"),
      // Not a plus: a phone's navigation bar has Obsidian's own beside it.
      icon: "circle-dollar-sign",
      callback: () => {
        this.#newTransaction();
      },
    });
    this.addCommand({
      id: "reload",
      name: t("command.reload"),
      icon: "refresh-cw",
      callback: () => void this.store.reload(true),
    });

    // .hueke files open in the Markdown editor; the editor extension colors them.
    try {
      this.registerExtensions(["hueke"], "markdown");
    } catch {
      // Another plugin already handles .hueke files.
    }
    this.registerEditorExtension(ledgerEditor(this.store, pathOf));
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        // A tab that showed a ledger file's reading view may now show another file.
        void this.#followModes();
        if (file?.extension !== "hueke") return;
        const before = this.activeRoot();
        this.#lastFile = file.path;
        // Its diagnostics are drawn in the editor once its ledger is loaded.
        const root = this.activeRoot();
        if (root !== undefined) this.store.want(root);
        void this.#applyOpenMode();
        // Only the views that follow the active file's ledger change, and only when it moves.
        if (this.activeRoot() === before) return;
        this.#refreshViews();
        this.#showStatus();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.#updateActions();
        // A switch between reading and editing is a change of layout.
        void this.#followModes();
        // The ledger page may have opened or closed.
        this.#refreshCatalog();
        this.#showStatus();
        this.#updateNewTabs();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        // Only on a root file, as its header button.
        if (!(file instanceof TFile) || !this.store.roots.has(file.path)) return;
        const root = file.path;
        menu.addItem((item) =>
          item
            .setTitle(t("open.page"))
            .setIcon(ICON)
            .onClick(() => void this.openView(LEDGER_VIEW, pageState(root))),
        );
      }),
    );

    this.register(
      this.store.on(() => {
        this.#showStatus();
        this.#updateActions();
      }),
    );

    this.addSettingTab(new HuekeSettingTab(this.app, this));
    // The vault's files are known only once the layout is ready. File events are followed from
    // then on: while the vault loads, Obsidian reports each file as created, which the first
    // load reads anyway.
    this.app.workspace.onLayoutReady(() => {
      const changed = (file: TAbstractFile): void => {
        if (isLedgerPath(file.path)) this.store.schedule();
      };
      this.registerEvent(this.app.vault.on("create", changed));
      this.registerEvent(
        this.app.vault.on("modify", (file) => {
          changed(file);
          this.#refreshReaders(file.path);
        }),
      );
      this.registerEvent(this.app.vault.on("delete", changed));
      this.registerEvent(
        this.app.vault.on("rename", (file, old) => {
          // The settings follow it, a folder of the scope too.
          const change = renamedPaths(this.settings, old, file.path);
          if (change) {
            // Nothing is drawn again until the store has found it there.
            void this.#save(change);
            this.store.schedule();
          }
          if (!isLedgerPath(file.path) && !isLedgerPath(old)) return;
          this.store.schedule();
          // The file opened last is still it, under its new name.
          if (this.#lastFile === old) this.#lastFile = file.path;
          void this.#followLedger(old, file.path);
          // An editor that showed the file under its old name still shows it.
          for (const leaf of this.app.workspace.getLeavesOfType("markdown"))
            if (leaf.view instanceof MarkdownView && this.#opened.get(leaf.view) === old)
              this.#opened.set(leaf.view, file.path);
          // A reading view follows its file to the new path.
          void this.#followModes();
        }),
      );
      void this.store.reload();
      // Schedules post their periods by the day; also after the device was asleep.
      this.registerInterval(
        window.setInterval(() => {
          this.store.checkDay();
        }, 60_000),
      );
      void this.#ensureCatalog();
      this.#updateNewTabs();
      // The tabs restored at start-up, or open when the plugin is enabled, stay as they were.
      for (const leaf of this.app.workspace.getLeavesOfType("markdown"))
        if (leaf.view instanceof MarkdownView && leaf.view.file?.extension === "hueke")
          this.#opened.set(leaf.view, leaf.view.file.path);
      void this.#followModes();
      void this.#writeAgentFiles();
    });
  }

  override onunload(): void {
    for (const action of this.#actions.values()) action.remove();
    this.#actions.clear();
    this.#clearNewTabs();
    for (const mounted of this.#readers.values()) mounted.unmount();
    this.#readers.clear();
    hideTooltip();
    this.store.dispose();
  }

  /** The settings saved with the plugin, with those this device keeps for itself. */
  async #savedSettings(): Promise<HuekeSettings> {
    const saved = settingsFrom(await this.loadData());
    const device: unknown = this.app.loadLocalStorage(DEVICE_KEY);
    if (device !== null) return { ...saved, ...deviceSettingsFrom(device) };
    // Earlier versions saved them with the others, whose next save leaves them out.
    this.app.saveLocalStorage(DEVICE_KEY, savedApart(saved).device);
    return saved;
  }

  /**
   * Changes the settings, and saves them where each is kept. What this device keeps for itself
   * leaves the plugin's file alone, so choosing a ledger never writes over another device's change.
   */
  async #save(change: Partial<HuekeSettings>): Promise<void> {
    this.settings = { ...this.settings, ...change };
    const changed = savedApart(change);
    const { device, shared } = savedApart(this.settings);
    if (Object.keys(changed.device).length > 0) this.app.saveLocalStorage(DEVICE_KEY, device);
    if (Object.keys(changed.shared).length > 0) await this.saveData(shared);
  }

  /** Saves a settings change; `reload` when it changes which ledgers there are or how they load. */
  async update(change: Partial<HuekeSettings>, reload: boolean): Promise<void> {
    await this.#save(change);
    await this.#follow(change.language !== undefined, reload);
  }

  /**
   * Obsidian calls this when the plugin's file was changed from outside, as by a sync: the settings
   * in it are taken, so that the next save here does not put the old ones back. A file that cannot
   * be read, as one not written in full yet, changes nothing.
   */
  override async onExternalSettingsChange(): Promise<void> {
    const data: unknown = await this.loadData().catch(() => null);
    if (typeof data !== "object" || data === null) return;
    const before = this.settings;
    const { recentLedgers, lastLedger } = before;
    this.settings = { ...settingsFrom(data), recentLedgers, lastLedger };
    const { language, scope, strict } = this.settings;
    await this.#follow(
      language !== before.language,
      scope !== before.scope || strict !== before.strict,
    );
  }

  /** Draws everything by the settings as they are now, after they changed. */
  async #follow(language: boolean, reload: boolean): Promise<void> {
    if (language) {
      // Every text drawn so far is in the old language, the controls too.
      chooseLanguage(this.settings.language);
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (leaf.view instanceof PanelView) leaf.view.panel.rebuild();
      });
      this.#showStatus();
      this.#clearNewTabs();
      this.#updateNewTabs();
    }
    if (reload) await this.store.reload();
    // Also after a reload: one that finds the ledgers as they were tells nobody.
    this.#refreshViews();
  }

  /** The ledger of the last .hueke file opened, if any ledger reads it. */
  activeRoot(): string | undefined {
    return this.store.rootOf(this.#lastFile);
  }

  /**
   * Shows a view: the open one of its type, or a new tab, with the given state. On a view already
   * open, the new state is a step in its history.
   */
  async openView(type: string, state?: Record<string, unknown>): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(type)[0] ?? null;
    // A tab not shown since start-up holds a placeholder; loaded, its saved state is kept.
    await leaf?.loadIfDeferred();
    if (leaf?.view instanceof PanelView && state) {
      leaf.view.navigate({ ...leaf.view.panel.getState(), ...state });
    } else if (!leaf || state) {
      leaf ??= workspace.getLeaf("tab");
      await leaf.setViewState({ type, active: true, ...(state && { state }) });
    }
    await workspace.revealLeaf(leaf);
    this.#closeDrawers();
  }

  /**
   * Opens a dialog over the ledger page, after opening the page on that ledger when it shows
   * another or none. A page already on it keeps its tab and history.
   */
  async #openPopup(root: string, link: PopupLink): Promise<void> {
    // A page in a tab not shown since start-up is loaded first, so it keeps its saved state.
    await this.app.workspace.getLeavesOfType(LEDGER_VIEW)[0]?.loadIfDeferred();
    const page = (): LedgerPage | undefined => {
      const view = this.app.workspace.getLeavesOfType(LEDGER_VIEW)[0]?.view;
      return view instanceof PanelView && view.panel instanceof LedgerPage ? view.panel : undefined;
    };
    if (page()?.shownRoot() === root) {
      const leaf = this.app.workspace.getLeavesOfType(LEDGER_VIEW)[0];
      if (leaf) await this.app.workspace.revealLeaf(leaf);
      this.#closeDrawers();
    } else await this.openView(LEDGER_VIEW, pageState(root));
    // Only once the page shows that ledger: a dialog on another closes as soon as it is drawn.
    const shown = page();
    if (shown?.shownRoot() === root) shown.popup(link);
  }

  /**
   * Opens the form for a new transaction over the ledger page, on its ledger, else the active
   * file's, else the one opened last; with no ledger to write it in, the page, where one is chosen
   * or created.
   */
  #newTransaction(): void {
    const root = this.#pageRoot() ?? this.activeRoot() ?? this.settings.lastLedger;
    if (!this.store.roots.has(root)) {
      void this.openView(LEDGER_VIEW);
      return;
    }
    void this.#openPopup(root, { kind: "form", seed: { mode: "new" } });
  }

  /**
   * On a phone the sidebars are drawers over the page: one left open, such as the catalog's after
   * choosing in it, would hide what was just opened.
   */
  #closeDrawers(): void {
    if (!Platform.isMobile) return;
    this.app.workspace.leftSplit.collapse();
    this.app.workspace.rightSplit.collapse();
  }

  /** Keeps the instructions for AI agents in the plugin's folder; the plugin works without them. */
  async #writeAgentFiles(): Promise<void> {
    const { dir } = this.manifest;
    if (dir === undefined) return;
    try {
      await writeAgentFiles(this.app.vault.adapter, dir);
    } catch (error) {
      console.error("Hueke: the instructions for AI agents were not written", error);
    }
  }

  /** Creates a file and the folders it is in, then reloads, as a write does. */
  async #createFile(path: string, text: string): Promise<"created" | "exists"> {
    const { vault } = this.app;
    const at = normalizePath(path);
    // Asked of the disk: on one that ignores case, a name that differs only in it is the same file.
    if (await vault.adapter.exists(at)) return "exists";
    const folder = at.slice(0, Math.max(at.lastIndexOf("/"), 0));
    if (folder !== "" && !(await vault.adapter.exists(folder))) await vault.createFolder(folder);
    await vault.create(at, text);
    await this.store.reload();
    return "created";
  }

  /**
   * Applies Core's patches to several files as one write: each file's text is read and checked
   * first, and only when none has changed are they written, each again against its text at that
   * moment. Then the ledgers reload at once, and a notice says what was written, with a button
   * that puts each file back as it was, while it is still as written. The ledgers do not wait for
   * the files to settle, so the next change is made on the new text.
   */
  async #applyEdits(edits: readonly FileEdit[], done: string): Promise<"applied" | "changed"> {
    const { vault } = this.app;
    const files = edits.map((e) => ({ edit: e, file: vault.getFileByPath(e.path) }));
    const ready: { file: TFile; edit: FileEdit; after: string }[] = [];
    for (const { edit, file } of files) {
      const text = file ? await vault.read(file) : undefined;
      const after = text === undefined ? undefined : applyPatches(text, edit.base, edit.patches);
      if (!file || after === undefined) {
        await this.store.reload();
        return "changed";
      }
      ready.push({ file, edit, after });
    }
    const written: { file: TFile; before: string; after: string }[] = [];
    for (const { file, edit, after } of ready) {
      if (!(await this.#replace(file, edit.base, after))) break;
      written.push({ file, before: edit.base, after });
    }
    if (written.length < ready.length) {
      // A file changed between the check and the write, or could not be written: what was
      // written is put back before the ledgers reload.
      await this.#restore(written);
      return "changed";
    }
    await this.store.reload();
    this.#undoNotice(done, written);
    return "applied";
  }

  /**
   * Writes a text over the one a file is expected to have; false when the file has another, or
   * could not be written, unless the text got there all the same.
   */
  async #replace(file: TFile, before: string, after: string): Promise<boolean> {
    const found: string[] = [];
    try {
      await this.app.vault.process(file, (text) => {
        found.push(text);
        return text === before ? after : text;
      });
      return found.at(-1) === before;
    } catch {
      return this.#reads(file, after);
    }
  }

  /** Whether a file has a text now; not when it cannot be read, as once it is deleted. */
  async #reads(file: TFile, text: string): Promise<boolean> {
    try {
      return (await this.app.vault.read(file)) === text;
    } catch {
      return false;
    }
  }

  /** A notice of a write, with a button that undoes it. */
  #undoNotice(
    done: string,
    written: readonly { file: TFile; before: string; after: string }[],
  ): void {
    const fragment = createFragment();
    fragment.createSpan({ text: done });
    const undo = fragment.createEl("button", { cls: "hueke-undo", text: t("write.undo") });
    const notice = new Notice(fragment, UNDO_NOTICE_MS);
    undo.addEventListener("click", (e) => {
      e.stopPropagation();
      notice.hide();
      void this.#restore(written).then((all) => {
        new Notice(t(all ? "write.undone" : "write.undoChanged"));
      });
    });
  }

  /**
   * Puts files back as they were before a write, each only while it is still as written; true
   * when every one was.
   */
  async #restore(
    written: readonly { file: TFile; before: string; after: string }[],
  ): Promise<boolean> {
    // Every file is read first: they are put back only when all are still as written.
    const now = await Promise.all(written.map(({ file, after }) => this.#reads(file, after)));
    let all = now.every((same) => same);
    if (all)
      for (const { file, before, after } of written)
        all = (await this.#replace(file, after, before)) && all;
    await this.store.reload();
    return all;
  }

  /**
   * Opens Obsidian's settings at Hueke's tab. Obsidian has no public API for it; `setting` is
   * what plugins commonly use, and without it nothing happens.
   */
  #openSettings(): void {
    const setting = (
      this.app as unknown as {
        readonly setting?: { open(): void; openTabById(id: string): unknown };
      }
    ).setting;
    setting?.open();
    setting?.openTabById(this.manifest.id);
  }

  /** Shows the catalog: the open one, or a new one in the right sidebar. */
  async openCatalog(): Promise<void> {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(CATALOG_VIEW)[0] ?? workspace.getRightLeaf(false);
    if (!leaf) return;
    if (leaf.view.getViewType() !== CATALOG_VIEW)
      await leaf.setViewState({ type: CATALOG_VIEW, active: true });
    await workspace.revealLeaf(leaf);
  }

  /**
   * Shows the catalog on the text search, with the cursor in its search box: Obsidian's own search
   * does not read `.hueke` files.
   */
  async searchText(): Promise<void> {
    await this.openCatalog();
    for (const leaf of this.app.workspace.getLeavesOfType(CATALOG_VIEW))
      if (leaf.view instanceof PanelView && leaf.view.panel instanceof CatalogView) {
        leaf.view.panel.searchText();
        return;
      }
  }

  /** Opens a module at a place, in a tab already showing it when there is one. */
  async reveal(place: Place): Promise<void> {
    const file = this.app.vault.getFileByPath(place.source);
    if (!(file instanceof TFile)) return;
    const { workspace } = this.app;
    const leaf =
      workspace
        .getLeavesOfType("markdown")
        .find((l) => l.view instanceof MarkdownView && l.view.file?.path === file.path) ??
      workspace.getLeaf("tab");
    if (!(leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path))
      await leaf.openFile(file);
    // Opened to be edited at a place: not as the opening mode says.
    if (leaf.view instanceof MarkdownView) this.#opened.set(leaf.view, file.path);
    await workspace.revealLeaf(leaf);
    this.#closeDrawers();
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || place.line === undefined) return;
    await this.#edit(view, place.line, place.column);
  }

  /** Opens a file of the vault, in a tab already showing it when there is one. */
  async #openFile(path: string): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return;
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | undefined;
    workspace.iterateRootLeaves((l) => {
      // A tab not shown since start-up is not loaded yet; its saved state has the file.
      const shown = l.view instanceof FileView ? l.view.file?.path : l.getViewState().state?.file;
      if (shown === path) leaf ??= l;
    });
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.openFile(file);
      // A kind Obsidian does not show opens in the system's program, and leaves the tab empty.
      if (leaf.view.getViewType() === "empty") {
        leaf.detach();
        return;
      }
    }
    await workspace.revealLeaf(leaf);
    this.#closeDrawers();
  }

  /**
   * Edits the file an editor shows, leaving its reading view, at a line and column (1-based) when
   * given. Except with Obsidian's way of opening files, editing is in source mode.
   */
  async #edit(view: MarkdownView, line?: number, column?: number): Promise<void> {
    if (view.getMode() !== "source") {
      const state = view.getState();
      const source = this.settings.openMode === "default" ? state.source : true;
      await view.setState({ ...state, mode: "source", source }, { history: false });
      void this.#followModes();
    }
    if (line === undefined) return;
    const pos = { line: line - 1, ch: (column ?? 1) - 1 };
    view.editor.setCursor(pos);
    view.editor.scrollIntoView({ from: pos, to: pos }, true);
    view.editor.focus();
  }

  /**
   * Opens the ledger page at a tab, on the ledger chosen in it: an open page keeps its ledger, a
   * new one is on the ledger opened last.
   */
  #openTab(link: PageLink): void {
    void this.openView(LEDGER_VIEW, pageState(undefined, link));
  }

  /** The ledger the first open ledger page shows. */
  #pageRoot(): string | undefined {
    const leaf = this.app.workspace.getLeavesOfType(LEDGER_VIEW)[0];
    if (!leaf) return undefined;
    if (leaf.view instanceof PanelView) return leaf.view.panel.shownRoot();
    // A page in a tab not shown since start-up is not loaded yet; its saved state has the ledger.
    const saved = savedLedger(leaf.getViewState().state, this.settings);
    return this.store.roots.has(saved) ? saved : undefined;
  }

  /** Keeps the ledger pages on a ledger whose file is renamed, also those not shown yet. */
  async #followLedger(old: string, path: string): Promise<void> {
    for (const leaf of this.app.workspace.getLeavesOfType(LEDGER_VIEW)) {
      await leaf.loadIfDeferred();
      if (leaf.view instanceof PanelView && leaf.view.panel.renamed(old, path))
        void this.app.workspace.requestSaveLayout();
    }
  }

  /** Redraws the catalog when the ledger it should show has moved. */
  #refreshCatalog(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(CATALOG_VIEW))
      if (leaf.view instanceof PanelView && leaf.view.panel instanceof CatalogView)
        leaf.view.panel.follow();
  }

  /**
   * Puts the catalog in the right sidebar at start-up when no catalog is open, without taking the
   * focus. Closing it lasts until the next start.
   */
  async #ensureCatalog(): Promise<void> {
    const { workspace } = this.app;
    if (workspace.getLeavesOfType(CATALOG_VIEW).length > 0) return;
    await workspace.getRightLeaf(false)?.setViewState({ type: CATALOG_VIEW, active: false });
  }

  /** Redraws the ledger views, for those that follow the active file's ledger. */
  #refreshViews(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof PanelView) {
        leaf.view.panel.refresh();
        leaf.view.refreshHeader();
      }
    });
    for (const mounted of this.#readers.values()) mounted.reader.refresh();
  }

  /**
   * Opens a .hueke file newly shown in the active editor as the setting says: in its reading view
   * or in source mode, or as Obsidian opens it. An editor coming back to a file it already shows,
   * such as on switching tabs, stays as it was left.
   */
  async #applyOpenMode(): Promise<void> {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const path = view?.file?.extension === "hueke" ? view.file.path : undefined;
    if (!view || path === undefined || this.#opened.get(view) === path) return;
    this.#opened.set(view, path);
    const state = view.getState();
    switch (this.settings.openMode) {
      case "reading":
        if (state.mode !== "preview")
          await view.setState({ ...state, mode: "preview" }, { history: false });
        break;
      case "source":
        if (state.mode !== "source" || state.source !== true)
          await view.setState({ ...state, mode: "source", source: true }, { history: false });
        break;
      case "default":
        break;
    }
    await this.#followModes();
  }

  /**
   * Draws the reading view in every editor showing a .hueke file in reading mode, and only there;
   * an editor of one in Live Preview goes to source mode, unless Obsidian's way is chosen.
   */
  async #followModes(): Promise<void> {
    const shown = new Set<MarkdownView>();
    const editing: MarkdownView[] = [];
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || view.file?.extension !== "hueke") continue;
      const path = view.file.path;
      if (view.getMode() !== "preview") {
        if (this.settings.openMode !== "default" && view.getState().source !== true)
          editing.push(view);
        continue;
      }
      shown.add(view);
      const mounted = this.#readers.get(view);
      if (mounted?.path === path) continue;
      mounted?.unmount();
      this.#readers.set(view, this.#mountReader(view, path));
    }
    for (const [view, mounted] of this.#readers)
      if (!shown.has(view)) {
        mounted.unmount();
        this.#readers.delete(view);
      }
    for (const view of editing)
      await view.setState({ ...view.getState(), source: true }, { history: false });
  }

  /**
   * Draws again the reading views of a file that changed. Obsidian gives the editor the new text
   * after the change is reported, so they wait a moment; a file of a loaded ledger is drawn again
   * by the reload as well.
   */
  #refreshReaders(path: string): void {
    for (const mounted of this.#readers.values())
      if (mounted.path === path)
        window.setTimeout(() => {
          mounted.reader.refresh();
        }, 250);
  }

  /**
   * The reading view of a .hueke file, over the Markdown Obsidian renders of it, which it hides.
   * Obsidian reports a file as opened before its editor has the text (`data` is then null, though
   * typed as a string): the file is then read here, and the view drawn once it is.
   */
  #mountReader(view: MarkdownView, path: string): MountedReader {
    const preview = view.previewMode.containerEl;
    preview.classList.add("hueke-reading");
    // One left behind, as by a version of the plugin that failed, would take half of the page.
    for (const left of preview.querySelectorAll(":scope > .hueke-reader")) left.remove();
    const el = preview.createDiv();
    let read: string | undefined;
    const text = (): string | undefined => {
      const data: unknown = view.data;
      return typeof data === "string" ? data : read;
    };
    const reader = new ModuleReader(this.host, {
      path,
      text,
      edit: (line) => void this.#edit(view, line),
    });
    const stop = reader.mount(el);
    const file = this.app.vault.getFileByPath(path);
    if (text() === undefined && file)
      void this.app.vault.cachedRead(file).then((found) => {
        read = found;
        reader.refresh();
      });
    return {
      path,
      reader,
      unmount: () => {
        stop();
        el.remove();
        preview.classList.remove("hueke-reading");
      },
    };
  }

  /**
   * A button that creates a ledger in every empty tab, among Obsidian's own, after the one that
   * creates a note. The list they are in is not in the API; where it is missing there is no
   * button. Newer versions draw them as buttons with an icon, older ones as lines of text.
   */
  #updateNewTabs(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("empty")) {
      const list = leaf.view.containerEl.querySelector(".empty-state-action-list");
      if (!list?.instanceOf(HTMLElement) || list.querySelector(`.${NEW_TAB_ACTION}`)) continue;
      const title = t("newLedger.title");
      const action = createDiv(`empty-state-action tappable ${NEW_TAB_ACTION}`);
      if (list.querySelector(".text-icon-button")) {
        action.addClass("text-icon-button", "mod-pill");
        setIcon(action.createSpan("text-button-icon"), ICON);
        action.createSpan({ cls: "text-button-label", text: title });
      } else action.setText(title);
      activatable(
        action,
        () => {
          openNewLedger(this.host, (path) => void this.#openNew(leaf, path));
        },
        "button",
      );
      list.insertBefore(action, list.children[1] ?? null);
    }
  }

  /** Opens a ledger just created: on the ledger page if one is open, else in the empty tab. */
  async #openNew(leaf: WorkspaceLeaf, path: string): Promise<void> {
    if (this.app.workspace.getLeavesOfType(LEDGER_VIEW).length === 0) {
      await leaf.setViewState({ type: LEDGER_VIEW, active: true, state: pageState(path) });
      return;
    }
    await this.openView(LEDGER_VIEW);
    // As choosing it there does: without the conditions set for the ledger before.
    const view = this.app.workspace.getLeavesOfType(LEDGER_VIEW)[0]?.view;
    if (view instanceof PanelView && view.panel instanceof LedgerPage)
      view.panel.chooseLedger(path);
  }

  #clearNewTabs(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("empty"))
      for (const el of leaf.view.containerEl.querySelectorAll(`.${NEW_TAB_ACTION}`)) el.remove();
  }

  /** A dashboard button in the header of every editor showing a ledger's root, and only there. */
  #updateActions(): void {
    const shown = new Set<MarkdownView>();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      shown.add(view);
      const path = view.file?.path;
      const isRoot = path !== undefined && this.store.roots.has(path);
      const action = this.#actions.get(view);
      if (isRoot && !action)
        this.#actions.set(
          view,
          view.addAction(ICON, t("open.page"), () => {
            const root = view.file?.path;
            if (root !== undefined) void this.openView(LEDGER_VIEW, pageState(root));
          }),
        );
      if (!isRoot && action) {
        action.remove();
        this.#actions.delete(view);
      }
    }
    // A closed editor's button went with it.
    for (const view of this.#actions.keys()) if (!shown.has(view)) this.#actions.delete(view);
  }

  /**
   * The status of the active file's ledger, else the page's; one not loaded yet is asked for, and
   * shown as loading meanwhile. Without either, that none is chosen, or that there is none.
   */
  #showStatus(): void {
    const { store } = this;
    const root = this.activeRoot() ?? this.#pageRoot();
    const entry = root === undefined ? undefined : store.ledgers.get(root);
    if (root === undefined) this.#status.removeAttribute("aria-label");
    else this.#status.setAttribute("aria-label", root);
    if (!entry) {
      if (root === undefined)
        this.#status.setText(
          t(
            store.problem?.kind === "loading"
              ? "status.loading"
              : store.roots.size > 0
                ? "status.unchosen"
                : "status.none",
          ),
        );
      else if (store.failures.has(root)) this.#status.setText(t("status.failed"));
      else {
        store.want(root);
        this.#status.setText(t("status.loading"));
      }
      return;
    }
    const errors = entry.diagnostics.filter((d) => d.severity === "error").length;
    const warnings = entry.diagnostics.filter((d) => d.severity === "warning").length;
    this.#status.setText(
      errors + warnings === 0 ? t("status.ok") : t("status.problems", { errors, warnings }),
    );
  }
}

/** The vault path of the .hueke file an editor shows. */
function pathOf(view: EditorView): string | undefined {
  const file = view.state.field(editorInfoField, false)?.file;
  return file?.extension === "hueke" ? file.path : undefined;
}

/** A reading view drawn in an editor: the file it shows, and what takes it away. */
interface MountedReader {
  readonly path: string;
  readonly reader: ModuleReader;
  readonly unmount: () => void;
}
