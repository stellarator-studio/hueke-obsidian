// What the tests share: a ledger from one text, loaded through the parser; declarations most
// ledgers start with; ledger files kept in memory; a stand-in document for the views to draw in;
// the context a view is drawn with, on a ledger.

import {
  check,
  Hueke,
  parse,
  type Commodity,
  type Transaction,
  type TransactionData,
} from "@hueke/hueke";
import { presenter } from "../srcs/ledger/display";
import { applyPatches } from "../srcs/ledger/patch";
import { LedgerStore, type LedgerFiles } from "../srcs/ledger/store";
import type { FileEdit } from "../srcs/ledger/write";
import type { Host, MenuEntry, PageLink, PopupLink } from "../srcs/ui/host";
import { DEFAULT_LEDGER_SETTINGS, type LedgerSettings } from "../srcs/ui/settings";
import type { PageContext } from "../srcs/ui/views/context";

export const ledger = (text: string): Hueke => ledgerOf({ "main.hueke": text });

/** A ledger from several modules; `main.hueke` is the root. */
export function ledgerOf(files: Readonly<Record<string, string>>): Hueke {
  const hueke = new Hueke();
  for (const [path, text] of Object.entries(files)) hueke.load(path, parse(path, text));
  hueke.init("main.hueke");
  return hueke;
}

/** A commodity of a ledger, failing the test when there is none. */
export function commodityOf(hueke: Hueke, id: string): Commodity {
  const commodity = hueke.commodities.find((c) => c.id === id);
  if (!commodity) throw new Error(`no commodity ${id}`);
  return commodity;
}

/** The transaction with this description. */
export function transactionOf(hueke: Hueke, description: string): Transaction {
  const found = hueke.transactions.find((t) => t.description === description);
  if (!found) throw new Error(`no transaction ${description}`);
  return found;
}

/** The first transaction of a text, as written. */
export function record(text: string): TransactionData {
  const item = parse("main.hueke", text).items.find((x) => x.kind === "transaction");
  if (!item) throw new Error("no transaction");
  return item;
}

export const DECLARATIONS = `option timezone Asia/Taipei

account-root Bank asset

commodity NTD
    precision 0
commodity USD
    precision 2

account Assets:Cash
    primary NTD
account Assets:Receivable
    obligation receivable
`;

/** Ledger files kept in memory, by path. */
export function memory(files: Readonly<Record<string, string>>): LedgerFiles {
  return {
    list: () => Object.keys(files),
    read: (path) => Promise.resolve(files[path]),
  };
}

/**
 * A platform that keeps settings and does nothing else, on a store without ledgers; `own` is what
 * a test gives in its place.
 */
export function hostOf(own: Partial<Host> = {}): Host {
  let settings = DEFAULT_LEDGER_SETTINGS;
  return {
    store: new LedgerStore(memory({}), () => settings),
    phone: false,
    sidebarMenu: false,
    settings: () => settings,
    update: (change) => {
      settings = { ...settings, ...change };
      return Promise.resolve();
    },
    activeRoot: () => undefined,
    pageRoot: () => undefined,
    reveal: () => undefined,
    hasFile: () => false,
    openFile: () => undefined,
    documents: () => [],
    openPage: () => undefined,
    openPopup: () => undefined,
    openCatalog: () => undefined,
    openSettings: () => undefined,
    showMenu: () => undefined,
    openDialog: () => () => undefined,
    applyEdits: () => Promise.resolve("applied"),
    createFile: () => Promise.resolve("created"),
    ...own,
  };
}

// The views draw into a document. The tests run without one, so a small stand-in gives what the
// views use: elements with classes, attributes, text, values, focus and listeners. An element is
// in the document while it is under a root `surface()` made.

type Child = FakeElement | { readonly text: string };

/**
 * What a listener gets: the element, and what the event was made with, such as its key or how far
 * a mouse wheel turned.
 */
interface FakeEvent {
  readonly target: FakeElement;
  readonly key?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly isComposing?: boolean;
  readonly deltaY?: number;
  readonly deltaMode?: number;
  readonly relatedTarget?: FakeElement | null;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

export class FakeElement {
  children: Child[] = [];
  parent: FakeElement | undefined;
  className = "";
  disabled = false;
  checked = false;
  tabIndex = -1;
  /** The lines a `<textarea>` shows. */
  rows = 0;
  /** A `<details>` element's state. */
  open = false;
  /** Nothing is laid out here: a test says how high an element is, and how far it is scrolled. */
  offsetHeight = 0;
  scrollTop = 0;
  /** Set on the root a `surface()` made, which stands for the document. */
  root = false;
  readonly style: FakeStyle = new FakeStyle();
  /** The `data-` attributes, by the rest of their names: `data-id` is `dataset.id`. */
  readonly dataset: Record<string, string> = new Proxy<Record<string, string>>(
    {},
    {
      get: (_, name) => this.getAttribute(dataName(name)) ?? undefined,
      set: (_, name, value: string) => {
        this.setAttribute(dataName(name), value);
        return true;
      },
    },
  );
  readonly #attrs = new Map<string, string>();
  readonly #listeners = new Map<string, ((e: FakeEvent) => void)[]>();
  #value: string | undefined;

  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDocument,
  ) {}

  get isConnected(): boolean {
    return this.root || (this.parent?.isConnected ?? false);
  }

  hasChildNodes(): boolean {
    return this.textContent !== "" || this.childElementCount > 0;
  }

  get childElementCount(): number {
    return this.children.filter((c) => c instanceof FakeElement).length;
  }

  readonly classList = {
    add: (...names: string[]): void => {
      this.className = [...this.#classes(), ...names].join(" ");
    },
    remove: (...names: string[]): void => {
      this.className = this.#classes()
        .filter((n) => !names.includes(n))
        .join(" ");
    },
    toggle: (name: string, on?: boolean): void => {
      if (on ?? !this.#classes().includes(name)) this.classList.add(name);
      else this.classList.remove(name);
    },
    contains: (name: string): boolean => this.#classes().includes(name),
  };

  #classes(): string[] {
    return this.className.split(" ").filter((n) => n !== "");
  }

  get value(): string {
    return this.#value ?? this.#attrs.get("value") ?? "";
  }
  set value(v: string) {
    this.#value = v;
  }
  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }
  set hidden(on: boolean) {
    if (on) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }
  get readOnly(): boolean {
    return this.hasAttribute("readonly");
  }
  set readOnly(on: boolean) {
    if (on) this.setAttribute("readonly", "");
    else this.removeAttribute("readonly");
  }
  get placeholder(): string {
    return this.#attrs.get("placeholder") ?? "";
  }
  set placeholder(v: string) {
    this.#attrs.set("placeholder", v);
  }
  get textContent(): string {
    return this.children.map((c) => (c instanceof FakeElement ? c.textContent : c.text)).join("");
  }
  set textContent(v: string) {
    this.replaceChildren();
    if (v !== "") this.children = [{ text: v }];
  }

  setAttribute(name: string, value: string): void {
    this.#attrs.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.#attrs.get(name) ?? null;
  }
  getAttributeNames(): string[] {
    return [...this.#attrs.keys()];
  }
  hasAttribute(name: string): boolean {
    return this.#attrs.has(name);
  }
  removeAttribute(name: string): void {
    this.#attrs.delete(name);
  }
  /** Puts an element last in this one, out of where it was. */
  appendChild(child: FakeElement): FakeElement {
    child.remove();
    child.parent = this;
    this.children.push(child);
    return child;
  }
  append(...items: (FakeElement | string)[]): void {
    for (const x of items)
      if (typeof x === "string") this.children.push({ text: x });
      else this.appendChild(x);
  }
  /** Puts an element right after this one. */
  after(child: FakeElement): void {
    const parent = this.parent;
    if (!parent) return;
    child.remove();
    child.parent = parent;
    parent.children.splice(parent.children.indexOf(this) + 1, 0, child);
  }
  replaceChildren(): void {
    for (const c of [...this.children]) if (c instanceof FakeElement) c.remove();
    this.children = [];
  }
  /** Takes the element out, and the focus out of it first, as a browser does. */
  remove(): void {
    const { activeElement } = this.ownerDocument;
    if (this.contains(activeElement)) activeElement?.blur();
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = undefined;
  }
  contains(other: unknown): boolean {
    for (let e = other instanceof FakeElement ? other : undefined; e; e = e.parent)
      if (e === this) return true;
    return false;
  }
  get parentElement(): FakeElement | null {
    return this.parent ?? null;
  }
  get firstElementChild(): FakeElement | null {
    return this.children.find((c) => c instanceof FakeElement) ?? null;
  }
  /** Whether a selector fits this element: those of the views, without one element in another. */
  matches(selector: string): boolean {
    return selector.split(",").some((one) => fits(this, one.trim()));
  }
  /** This element, or the nearest one it is in, that a selector fits. */
  closest(selector: string): FakeElement | null {
    return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
  }
  getBoundingClientRect(): { top: number; bottom: number; left: number; right: number } {
    return { top: 0, bottom: 0, left: 0, right: 0 };
  }
  /** The elements under this one that a selector fits, in document order. */
  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((c) =>
      c instanceof FakeElement
        ? [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]
        : [],
    );
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  /** Moves the focus here, unless the element is no longer in the document. */
  focus(): void {
    const before = this.ownerDocument.activeElement;
    if (before === this || !this.isConnected) return;
    this.ownerDocument.activeElement = this;
    before?.fire("blur", { relatedTarget: this });
    before?.fire("focusout", { relatedTarget: this });
    this.fire("focus", { relatedTarget: before });
    this.fire("focusin", { relatedTarget: before });
  }
  /** The focus goes nowhere, as after a press on what takes none. */
  blur(): void {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    this.fire("blur", { relatedTarget: null });
    this.fire("focusout", { relatedTarget: null });
  }
  click(): void {
    this.fire("click");
  }
  select(): void {
    // Nothing the tests need.
  }
  setSelectionRange(): void {
    // Nothing the tests need.
  }
  scrollIntoView(): void {
    // Nothing the tests need.
  }
  addEventListener(type: string, listener: (e: FakeEvent) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  removeEventListener(): void {
    // Nothing the tests need.
  }

  /**
   * Runs the listeners of an event, as the user would cause it, here and on the way up; the focus
   * coming or going is told on the way up by `focusin` and `focusout` alone.
   */
  fire(type: string, init: Partial<Omit<FakeEvent, "target">> = {}): void {
    let stopped = false;
    let ended = false;
    const event: FakeEvent = {
      target: this,
      preventDefault: () => undefined,
      ...init,
      stopPropagation: () => {
        stopped = true;
      },
      stopImmediatePropagation: () => {
        stopped = ended = true;
      },
    };
    const run = (e: FakeElement): void => {
      for (const listener of e.#listeners.get(type) ?? []) {
        listener(event);
        if (ended) return;
      }
      if (!stopped && e.parent && type !== "focus" && type !== "blur") run(e.parent);
    };
    run(this);
  }

  /** The elements under this one with a class, in document order. */
  all(cls: string): FakeElement[] {
    return this.querySelectorAll(`.${cls}`);
  }

  /** The one element under this one with a class. */
  one(cls: string): FakeElement {
    const [first] = this.all(cls);
    if (!first) throw new Error(`no .${cls}`);
    return first;
  }

  /** The elements under this one with a tag. */
  tags(tag: string): FakeElement[] {
    return this.querySelectorAll(tag);
  }

  /** Types a value into a field. */
  type(value: string): void {
    this.value = value;
    this.fire("input");
  }
}

/** The attribute of a `dataset` name: `data-from-day` of `fromDay`. */
const dataName = (name: string | symbol): string =>
  `data-${String(name).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** An element's own styles: those set by name, and custom properties such as `--height`. */
class FakeStyle {
  [name: string]: unknown;
  setProperty(name: string, value: string): void {
    this[name] = value;
  }
}

/** A tag, a class, an attribute or `:not(…)` of a selector. */
const SELECTOR_PART = /^(?:([a-z][\w-]*)|\.([\w-]+)|\[([\w-]+)(?:=([\w-]+))?\]|:not\(([^)]+)\))/;

/** Whether every part of a selector, such as `input:not([readonly])`, is so of an element. */
function fits(e: FakeElement, selector: string): boolean {
  for (let rest = selector; rest !== "";) {
    const part = SELECTOR_PART.exec(rest);
    if (!part) throw new Error(`no such selector here: ${selector}`);
    const [whole, tag, cls, attr, value, not] = part;
    const fit =
      tag !== undefined
        ? e.tagName === tag
        : cls !== undefined
          ? e.classList.contains(cls)
          : attr !== undefined
            ? value === undefined
              ? e.hasAttribute(attr)
              : e.getAttribute(attr) === value
            : not !== undefined && !fits(e, not);
    if (!fit) return false;
    rest = rest.slice(whole.length);
  }
  return true;
}

/** The window of a touch screen, with what a sheet asks of it; no keyboard comes up. */
const TOUCH = {
  innerHeight: 800,
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
  matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
  setInterval: (run: () => void, ms: number) => setInterval(run, ms),
  clearInterval: (id: ReturnType<typeof setInterval>): void => {
    clearInterval(id);
  },
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};

class FakeDocument {
  readonly documentElement: FakeElement = new FakeElement("html", this);
  readonly body: FakeElement = new FakeElement("body", this);
  activeElement: FakeElement | null = null;
  readonly #listeners = new Map<string, Set<(e: FakeEvent) => void>>();
  /** No window, as most views do without one, or a touch screen's. */
  constructor(readonly defaultView: typeof TOUCH | null = null) {
    // A sheet is drawn in the body, beside the view.
    this.body.root = true;
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
  addEventListener(type: string, listener: (e: FakeEvent) => void): void {
    const all = this.#listeners.get(type) ?? new Set();
    this.#listeners.set(type, all.add(listener));
  }
  removeEventListener(type: string, listener: (e: FakeEvent) => void): void {
    this.#listeners.get(type)?.delete(listener);
  }
  /** Runs what listens on the document, such as for a press or a key anywhere. */
  fire(type: string, init: Partial<FakeEvent> = {}): void {
    const event: FakeEvent = {
      target: this.body,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      stopImmediatePropagation: () => undefined,
      ...init,
    };
    for (const listener of [...(this.#listeners.get(type) ?? [])]) listener(event);
  }
}

/** An element to draw into, in the document, and the same as the views see it. */
export function surface(o: { readonly touch?: boolean } = {}): {
  el: FakeElement;
  html: HTMLElement;
} {
  const el = new FakeDocument(o.touch ? TOUCH : null).createElement("div");
  el.root = true;
  return { el, html: el as unknown as HTMLElement };
}

/** Lets what waits for typing to pause go on. */
export const typed = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 170));

/** Longer than a form's field waits, once left, before its chip comes back. */
export const left = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 70));

/** The chips under an element as they read, with their ×: `["09:30 Tokyo×", "+ Tag"]`. */
export const chipsOf = (el: FakeElement): string[] =>
  el.all("hueke-chip").map((x) => x.textContent);

/** What the list under a text field offers now; nothing while it is closed. */
export function listed(input: FakeElement): string[] {
  const drop = input.parent?.one("hueke-picker-drop");
  if (!drop || drop.hidden) return [];
  return drop.all("hueke-picker-row").map((x) => x.textContent);
}

/** The element with the focus. */
export const focused = (el: FakeElement): FakeElement | null => el.ownerDocument.activeElement;

/**
 * A view's context on a ledger, with a host that records what is written, the menus shown and
 * the dialogs asked for; `reload` swaps the ledger, as the platform does after a file changed.
 */
export function contextOf(
  first: Hueke,
  o: {
    readonly settings?: Partial<LedgerSettings>;
    readonly applyEdits?: (edits: readonly FileEdit[]) => Promise<"applied" | "changed">;
    /** The files that are not ledger files, those changed last first. */
    readonly documents?: readonly string[];
  } = {},
) {
  const written: { edits: readonly FileEdit[]; done: string }[] = [];
  const menus: (readonly MenuEntry[])[] = [];
  const popups: PopupLink[] = [];
  const opened: PageLink[] = [];
  const files: string[] = [];
  const settings = { ...DEFAULT_LEDGER_SETTINGS, ...o.settings };
  const host = hostOf({
    settings: () => settings,
    hasFile: (path) => o.documents?.includes(path) ?? false,
    documents: () => o.documents ?? [],
    showMenu: (entries) => {
      menus.push(entries);
    },
    applyEdits: (edits, done) => {
      written.push({ edits, done });
      return o.applyEdits ? o.applyEdits(edits) : Promise.resolve("applied");
    },
  });
  const counts = { redraws: 0, closed: 0 };
  let redraw = (): void => undefined;
  let hueke = first;
  let diagnostics = check(first);
  let show = presenter(first, settings);
  const c: PageContext = {
    host,
    get root() {
      return hueke.root;
    },
    get ledger() {
      return hueke;
    },
    get diagnostics() {
      return diagnostics;
    },
    get show() {
      return show;
    },
    open: (link) => {
      opened.push(link);
    },
    popup: (link) => {
      popups.push(link);
    },
    openFile: (path) => {
      files.push(path);
    },
    redraw: () => {
      counts.redraws++;
      redraw();
    },
    save: () => undefined,
    navigate: (change) => {
      change();
    },
    close: () => {
      counts.closed++;
    },
  };
  return {
    c,
    written,
    menus,
    popups,
    opened,
    /** The files opened. */
    files,
    counts,
    /** Draws again into a fresh element on every redraw, as a dialog does. */
    redrawWith(draw: () => void): void {
      redraw = draw;
    },
    /** Swaps in a ledger loaded again, and draws again. */
    reload(next: Hueke): void {
      hueke = next;
      diagnostics = check(next);
      show = presenter(next, settings);
      c.redraw();
    },
  };
}

/** Lets a write under way finish: the check waits for one turn of timers first. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

/** The text of a file once one write's edits to it are applied. */
export function after(edits: readonly FileEdit[], path: string): string | undefined {
  const edit = edits.find((e) => e.path === path);
  return edit && applyPatches(edit.base, edit.base, edit.patches);
}
