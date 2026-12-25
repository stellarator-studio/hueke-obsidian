// The reading view of one ledger file: what the module is and where it stands in its ledger, the
// ledger settings, and every directive in written order, one line each, with its text on demand;
// or, with every text shown, the text alone, one directive after the other as in the file.
// It is not a ledger panel: it follows one file, not a chosen ledger, and draws it on its own when
// no loaded ledger reads it.

import {
  parse,
  type Diagnostic,
  type Hueke,
  type LedgerSettings,
  type ModuleData,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { HIDDEN } from "../../ledger/display";
import { accountIndex, commodityIndex, entityIndex } from "../../ledger/memo";
import {
  moduleView,
  type Directive,
  type DirectiveKind,
  type ModuleView,
} from "../../ledger/module";
import { metadataKey } from "../../ledger/metadata";
import { optionStates, OPTION_NAMES, type OptionName } from "../../ledger/options";
import { findRule } from "../../ledger/period-list";
import { placeOf, placeText, type Place } from "../../ledger/place";
import { tokens } from "../../ledger/tokens";
import { activatable, clear, createDiv, createEl, createSpan, pressable } from "../dom";
import { entityLink, type Host } from "../host";
import { diagnosticLine, factList, iconButton, linkTo } from "./controls";
import { OPTION_LABELS } from "./options";

/** How many directives are drawn at first, and how many more each time more are asked for. */
const BATCH = 200;

/** The file a reading view shows, as the platform has it. */
interface ReaderSource {
  readonly path: string;
  /** The file's text now; none while the platform has not read it yet. */
  text(): string | undefined;
  /** Leaves the reading view to edit the file, at a line (1-based) when given. */
  edit(line?: number): void;
}

/** The module to draw, and the ledger it is part of when a loaded ledger read this text. */
interface Shown {
  readonly view: ModuleView;
  readonly root?: string;
  readonly ledger?: Hueke;
  readonly diagnostics: readonly Diagnostic[];
  /** Why there are no checks, said under the title. */
  readonly note?: string;
}

export class ModuleReader {
  #el: HTMLElement | undefined;
  /** Only directives of this kind are listed; all without. */
  #kind: DirectiveKind | undefined;
  /** How many directives are drawn. */
  #limit = BATCH;
  /** The directives whose text is shown, by their place in the file. */
  readonly #open = new Set<number>();
  /** The directive opened or closed from the keyboard: the next drawing gives it the focus back. */
  #refocus: number | undefined;
  /** The last parse of a text no ledger read, kept while the text stays. */
  #parsed: { readonly text: string; readonly module: ModuleData } | undefined;
  /**
   * The module view last worked out, kept while the module, its ledger and the diagnostics are the
   * same, so choosing a kind or opening a line does not work it out again.
   */
  #view:
    | {
        readonly module: ModuleData;
        readonly ledger: Hueke | undefined;
        readonly diagnostics: readonly Diagnostic[];
        readonly view: ModuleView;
      }
    | undefined;

  constructor(
    private readonly host: Host,
    private readonly source: ReaderSource,
  ) {}

  /** Draws into `container`, which scrolls, and follows the ledgers; returns what stops it. */
  mount(container: HTMLElement): () => void {
    container.classList.add("hueke-view", "hueke-reader");
    this.#el = container;
    const off = this.host.store.on(() => {
      this.refresh();
    });
    this.refresh();
    return () => {
      off();
      clear(container);
      this.#el = undefined;
    };
  }

  /** Draws again, keeping the scroll position; nothing while there is no text yet. */
  refresh(): void {
    const el = this.#el;
    if (!el) return;
    const text = this.source.text();
    const top = el.scrollTop;
    clear(el);
    if (text === undefined) return;
    const shown = this.#shown(text);
    this.#head(el, shown);
    this.#settings(el, shown);
    this.#directives(el, shown);
    el.scrollTop = top;
  }

  #shown(text: string): Shown {
    const { store } = this.host;
    const { path } = this.source;
    const root = store.rootOf(path);
    const entry = root === undefined ? undefined : store.ledgers.get(root);
    const data = entry?.ledger.data.get(path);
    if (entry && data?.text === text)
      return {
        view: this.#moduleView(data, entry.ledger, entry.diagnostics),
        root: entry.root,
        ledger: entry.ledger,
        diagnostics: entry.diagnostics.filter((d) => d.source === path),
      };
    if (this.#parsed?.text !== text) this.#parsed = { text, module: parse(path, text) };
    const { module } = this.#parsed;
    const failed = root === undefined ? undefined : store.failures.get(root);
    if (root !== undefined && failed === undefined) store.want(root);
    return {
      view: this.#moduleView(module, undefined, module.diagnostics),
      ...(root !== undefined && { root }),
      diagnostics: module.diagnostics,
      note:
        failed !== undefined
          ? t("store.failed", { message: failed })
          : t(root === undefined ? "reader.alone" : "reader.loading"),
    };
  }

  /** The module view, worked out again only for another module, ledger or diagnostics. */
  #moduleView(
    module: ModuleData,
    ledger: Hueke | undefined,
    diagnostics: readonly Diagnostic[],
  ): ModuleView {
    const kept = this.#view;
    if (kept?.module === module && kept.ledger === ledger && kept.diagnostics === diagnostics)
      return kept.view;
    // Lines opened are by their place in the module, which a new text may have moved.
    if (kept && kept.module.text !== module.text) this.#open.clear();
    const view = moduleView(this.source.path, module, ledger, diagnostics);
    this.#view = { module, ledger, diagnostics, view };
    return view;
  }

  /** The module: its path, its ledger, what brings it in and what it brings in, and its comments. */
  #head(el: HTMLElement, s: Shown): void {
    const head = createDiv(el, { cls: "hueke-reader-head" });
    // On phones, the name as a note has it: Obsidian's own title, which its settings can hide.
    const name = this.source.path.replace(/^.*\//, "").replace(/\.[^.]+$/, "");
    const title = createDiv(head, { cls: "hueke-reader-name" });
    createDiv(title, { cls: "inline-title", text: name });
    const top = createDiv(head, { cls: "hueke-reader-title" });
    createSpan(top, { cls: "hueke-reader-path", text: this.source.path });
    const { root } = s;
    if (root === this.source.path)
      createSpan(top, { cls: "hueke-chip", text: t("catalog.file.root") });
    else if (root !== undefined) {
      const part = createSpan(top, {
        cls: "hueke-reader-ledger",
        text: t("reader.partOf", { root }),
      });
      activatable(part, () => {
        this.host.openPage(root, { tab: "flow" });
      });
    }
    if (s.note !== undefined) createDiv(head, { cls: "hueke-reader-note", text: s.note });

    const fact = factList(createEl(head, "dl", { cls: "hueke-facts" }));
    const { view } = s;
    if (view.includedBy.length > 0)
      fact(t("reader.includedBy"), undefined, (dd) => {
        for (const place of view.includedBy) this.#placeLink(dd, place);
      });
    if (view.includes.length > 0)
      fact(t("reader.includes"), undefined, (dd) => {
        for (const inc of view.includes) {
          const link = createDiv(dd, { text: inc.path ?? inc.written });
          if (inc.path !== undefined) linkTo(link, this.host, { source: inc.path });
        }
      });
    if (view.dates) fact(t("reader.dates"), t("timeline.span", view.dates));
    const errors = s.diagnostics.filter((d) => d.severity === "error").length;
    const warnings = s.diagnostics.filter((d) => d.severity === "warning").length;
    if (errors + warnings > 0)
      fact(t("reader.problems"), undefined, (dd) => {
        const link = createSpan(dd, { text: t("reader.problems.count", { errors, warnings }) });
        if (root !== undefined) link.classList.add("hueke-link");
        if (root !== undefined)
          activatable(link, () => {
            this.host.openPage(root, { tab: "diagnostics" });
          });
      });
    const comments = view.module.comments;
    if (comments.length > 0)
      createEl(head, "pre", {
        cls: "hueke-reader-comments",
        text: comments.map((c) => c.note.text).join("\n"),
      });
  }

  /**
   * The ledger settings. The root lists every setting, in effect, written or by default; another
   * file lists only those it writes, which take no effect.
   */
  #settings(el: HTMLElement, s: Shown): void {
    const isRoot = s.root === this.source.path;
    const written = s.view.directives.filter((d) => d.item.kind === "option");
    if (!(isRoot && s.ledger) && written.length === 0) return;
    const section = createDiv(el, { cls: "hueke-reader-section" });
    const title = createDiv(section, { cls: "hueke-reader-section-title" });
    createSpan(title, { text: t("reader.settings") });
    const list = createDiv(section, { cls: "hueke-reader-settings" });
    const { ledger, root } = s;
    if (isRoot && ledger && root !== undefined) {
      iconButton(title, "settings", t("options.title"), () => {
        this.host.openPopup(root, { kind: "options" });
      });
      for (const state of optionStates(ledger, s.diagnostics)) {
        const row = createDiv(list, {
          cls: `hueke-reader-setting${state.written === undefined ? " is-default" : ""}`,
        });
        createSpan(row, { cls: "hueke-reader-setting-name", text: t(OPTION_LABELS[state.name]) });
        createSpan(row, {
          cls: "hueke-reader-setting-value",
          text: settingText(ledger.settings, state.name),
        });
        const [span] = state.spans;
        if (state.written === undefined)
          createSpan(row, { cls: "hueke-reader-setting-place", text: t("options.default") });
        else if (span)
          this.#placeLink(row, placeOf(ledger, root, span), "hueke-reader-setting-place");
      }
      return;
    }
    if (s.root !== undefined && !isRoot)
      createDiv(section, { cls: "hueke-reader-note", text: t("reader.settings.ignored") });
    for (const d of written) {
      const [name = "", ...rest] = d.item.kind === "option" ? d.item.args : [];
      const row = createDiv(list, { cls: "hueke-reader-setting" });
      const known = OPTION_NAMES.find((n) => n === name);
      createSpan(row, {
        cls: "hueke-reader-setting-name",
        text: known ? t(OPTION_LABELS[known]) : name,
      });
      createSpan(row, { cls: "hueke-reader-setting-value", text: rest.join(" ") });
      this.#lineLink(row, d.line, "hueke-reader-setting-place");
    }
  }

  /** The directives in written order, those of the kind chosen, with chips to choose a kind. */
  #directives(el: HTMLElement, s: Shown): void {
    const section = createDiv(el, { cls: "hueke-reader-section" });
    const title = createDiv(section, { cls: "hueke-reader-section-title" });
    createSpan(title, { text: t("reader.directives") });
    const showText = this.host.settings().readerText;
    const toggle = iconButton(title, "file-text", t("reader.text"), () => {
      void this.host.update({ readerText: !showText }, false);
    });
    toggle.setAttribute("aria-pressed", String(showText));
    toggle.classList.toggle("is-active", showText);

    const { directives, counts } = s.view;
    if (directives.length === 0) {
      createDiv(section, { cls: "hueke-empty", text: t("reader.empty") });
      return;
    }
    // A kind chosen that the file no longer has lists everything.
    if (this.#kind !== undefined && !counts.some(([k]) => k === this.#kind)) this.#kind = undefined;
    const chips = createDiv(section, { cls: "hueke-chips hueke-reader-kinds" });
    const chip = (kind: DirectiveKind | undefined, count: number): void => {
      const c = createSpan(chips, {
        cls: `hueke-chip${kind === this.#kind ? " is-current" : ""}`,
        text: `${kind === undefined ? t("reader.all") : kindText(kind)} ${String(count)}`,
      });
      activatable(
        c,
        () => {
          this.#kind = kind;
          this.#limit = BATCH;
          this.refresh();
        },
        "button",
      );
    };
    chip(undefined, directives.length);
    for (const [kind, count] of counts) chip(kind, count);

    const list = createDiv(section, { cls: "hueke-reader-list" });
    const chosen = directives
      .map((d, i) => [d, i] as const)
      .filter(([d]) => this.#kind === undefined || d.item.kind === this.#kind);
    for (const [d, i] of chosen.slice(0, this.#limit))
      if (showText) this.#text(list, s, d);
      else this.#row(list, s, d, i);
    const left = chosen.length - this.#limit;
    if (left > 0) {
      const more = createEl(section, "button", {
        cls: "hueke-reader-more",
        text: t("list.more", { count: left }),
      });
      more.addEventListener("click", () => {
        this.#limit += BATCH;
        this.refresh();
      });
    }
  }

  /** One directive: its line, its kind, what it says in short, and its text when open. */
  #row(list: HTMLElement, s: Shown, d: Directive, index: number): void {
    const open = this.#open.has(index);
    const severity = worst(d.diagnostics);
    const row = createDiv(list, {
      cls: `hueke-reader-row${open ? " is-open" : ""}${severity ? ` has-${severity}` : ""}`,
    });
    const line = createDiv(row, { cls: "hueke-reader-summary" });
    this.#lineLink(line, d.line, "hueke-reader-line");
    createSpan(line, { cls: "hueke-reader-kind", text: kindText(d.item.kind) });
    const main = createSpan(line, { cls: "hueke-reader-main" });
    const aside = createSpan(line, { cls: "hueke-reader-aside" });
    this.#summary(main, aside, s, d);
    // Clicking the line, not a link in it, shows or hides the text.
    const toggle = (): void => {
      if (this.#open.has(index)) this.#open.delete(index);
      else this.#open.add(index);
      this.refresh();
    };
    line.addEventListener("click", (e) => {
      if (!(e.target as Element).closest(".hueke-link, [role=link]")) toggle();
    });
    pressable(
      line,
      () => {
        this.#refocus = index;
        toggle();
      },
      "button",
    );
    line.setAttribute("aria-expanded", String(open));
    if (this.#refocus === index) {
      this.#refocus = undefined;
      line.focus({ preventScroll: true });
    }
    if (!open) return;
    this.#written(row, s, d);
  }

  /**
   * A directive as its text, beside its line number: where every text is shown they follow one
   * another as in the file. A balance still says whether it holds, and a transaction opens.
   */
  #text(list: HTMLElement, s: Shown, d: Directive): void {
    const severity = worst(d.diagnostics);
    const row = createDiv(list, {
      cls: `hueke-reader-written${severity ? ` has-${severity}` : ""}`,
    });
    this.#lineLink(row, d.line, "hueke-reader-line");
    this.#written(createDiv(row, { cls: "hueke-reader-body" }), s, d);
    const aside = createDiv(row, { cls: "hueke-reader-aside" });
    this.#check(aside, d);
    const { transaction } = d;
    const { root } = s;
    if (transaction && root !== undefined)
      iconButton(aside, "panel-top-open", t("popup.transaction"), () => {
        this.host.openPopup(root, { kind: "transaction", id: transaction.id });
      });
  }

  /** A directive's text as written, and what is wrong with it. */
  #written(parent: HTMLElement, s: Shown, d: Directive): void {
    // No `pre`: the platform frames one in its reading view as a block of code.
    highlighted(
      createDiv(parent, { cls: "hueke-reader-text" }),
      d.text,
      this.host.settings().hideAmounts,
    );
    for (const diagnostic of d.diagnostics)
      if (s.ledger) diagnosticLine(parent, this.host, s.ledger, diagnostic);
      else
        createDiv(parent, {
          cls: `hueke-option-diagnostic hueke-${diagnostic.severity}`,
          text: `${diagnostic.code}: ${diagnostic.message}`,
        });
  }

  /** Whether a Balance assertion holds; nothing for what is none, or not checked. */
  #check(parent: HTMLElement, d: Directive): void {
    const { check } = d;
    if (!check || check.status === "unchecked") return;
    const holds = check.status !== "mismatch";
    createSpan(parent, {
      cls: `hueke-reader-check ${holds ? "is-ok" : "hueke-error"}`,
      text: t(holds ? "assertion.holds" : "assertion.failed"),
    });
  }

  /** What a directive says, in short: its main part, and at the right, an amount or a check. */
  #summary(main: HTMLElement, aside: HTMLElement, s: Shown, d: Directive): void {
    const { item } = d;
    const { ledger, root } = s;
    const part = (text: string, cls = ""): HTMLElement =>
      createSpan(main, {
        cls: cls === "" ? "hueke-reader-part" : `hueke-reader-part ${cls}`,
        text,
      });
    const popup = (e: HTMLElement, open: () => void): void => {
      e.classList.add("hueke-link");
      activatable(e, open);
    };
    switch (item.kind) {
      case "transaction": {
        part(item.effective.slice(0, 10), "hueke-reader-date");
        if (item.mark !== undefined) part(item.mark, "hueke-tok-mark");
        const title = part(
          item.description ?? t("transaction.untitled"),
          item.description === undefined ? "hueke-reader-faint" : "",
        );
        const tx = d.transaction;
        if (tx && root !== undefined)
          popup(title, () => {
            this.host.openPopup(root, { kind: "transaction", id: tx.id });
          });
        part(item.postings.map((p) => p.account).join(" · "), "hueke-reader-accounts");
        const amount = item.postings.find((p) => p.amount !== undefined)?.amount;
        if (amount !== undefined) aside.textContent = this.#amount(amount);
        return;
      }
      case "balance": {
        part(item.time.slice(0, 10), "hueke-reader-date");
        this.#account(part(item.account, "hueke-tok-account"), ledger, root, item.account);
        aside.textContent = this.#amount(item.amount);
        this.#check(aside, d);
        return;
      }
      case "price":
        part(item.time.slice(0, 10), "hueke-reader-date");
        part(item.commodity);
        aside.textContent = this.#amount(item.amount);
        return;
      case "account": {
        const [id = ""] = item.args;
        this.#account(part(id, "hueke-tok-account"), ledger, root, id);
        if (item.anchor) part(`%${item.anchor.name}`, "hueke-tok-anchor");
        return;
      }
      case "commodity": {
        const [id = ""] = item.args;
        const e = part(id);
        if (ledger && root !== undefined && commodityIndex(ledger).has(id))
          popup(e, () => {
            this.host.openPopup(root, { kind: "commodity", id });
          });
        return;
      }
      case "entity": {
        const [id = ""] = item.args;
        const e = part(`@${id}`, "hueke-tok-entity");
        if (ledger && root !== undefined && entityIndex(ledger).has(id))
          popup(e, () => {
            this.host.openPage(root, entityLink(id));
          });
        return;
      }
      case "metadata": {
        const [key = ""] = item.args;
        const e = part(key, "hueke-tok-key");
        if (ledger && root !== undefined && metadataKey(ledger, root, key))
          popup(e, () => {
            this.host.openPopup(root, { kind: "metadata", key });
          });
        const written = (name: string): string[] =>
          item.lines.flatMap((l) => (l.kind === "property" && l.key === name ? [l.value] : []));
        const [name] = written("display-name");
        if (name !== undefined) part(name);
        // The type, with the values of a choice after it.
        const [type] = written("type");
        const choices = written("choice").join(", ");
        if (type !== undefined)
          part(choices === "" ? type : `${type}: ${choices}`, "hueke-reader-accounts");
        return;
      }
      case "include": {
        const [written = ""] = item.args;
        const e = part(written);
        const target = s.view.includes.find((i) => i.line === d.line)?.path;
        if (target !== undefined) linkTo(e, this.host, { source: target });
        return;
      }
      case "schedule":
      case "installment":
      case "rule": {
        const id = item.anchor?.name;
        const e = id === undefined ? undefined : part(`%${id}`, "hueke-tok-anchor");
        if (e && id !== undefined && ledger && root !== undefined && findRule(ledger, id))
          popup(e, () => {
            this.host.openPage(root, { tab: "planning", rule: id });
          });
        if (item.tail?.description !== undefined) part(item.tail.description);
        return;
      }
      case "module":
        part(
          [...item.args, ...(item.description === undefined ? [] : [item.description])].join(" "),
        );
        return;
      case "option":
      case "account-root":
        part(item.args.join(" "));
        return;
    }
    // A kind Core adds is not left without a summary.
    item satisfies never;
  }

  /** An amount as written, or `HIDDEN` while amounts are hidden. */
  #amount(written: string): string {
    return this.host.settings().hideAmounts ? HIDDEN : written;
  }

  /** An account's name, opening its dialog when the ledger has it. */
  #account(e: HTMLElement, ledger: Hueke | undefined, root: string | undefined, id: string): void {
    if (!ledger || root === undefined || !accountIndex(ledger).has(id)) return;
    e.classList.add("hueke-link");
    activatable(e, () => {
      this.host.openPopup(root, { kind: "account", id });
    });
  }

  /** A line of this file, leaving the reading view to edit it there. */
  #lineLink(parent: HTMLElement, line: number, cls: string): void {
    const e = createSpan(parent, { cls: `${cls} hueke-link`, text: line > 0 ? String(line) : "" });
    if (line <= 0) return;
    e.setAttribute("title", placeText({ source: this.source.path, line }));
    activatable(e, () => {
      this.source.edit(line);
    });
  }

  /** A place, as `path:line`, opening it; one in this file is edited where the reader is. */
  #placeLink(parent: HTMLElement, place: Place | undefined, cls = ""): void {
    if (!place) return;
    const e = createDiv(parent, { cls, text: placeText(place) });
    if (place.source === this.source.path) {
      e.classList.add("hueke-link");
      activatable(e, () => {
        this.source.edit(place.line);
      });
    } else linkTo(e, this.host, place);
  }
}

/** A kind as the list names it: a declaration by its keyword, a transaction in words. */
function kindText(kind: DirectiveKind): string {
  return kind === "transaction" ? t("reader.transaction") : kind;
}

/** The most severe of some diagnostics. */
function worst(diagnostics: readonly Diagnostic[]): "error" | "warning" | undefined {
  if (diagnostics.some((d) => d.severity === "error")) return "error";
  if (diagnostics.some((d) => d.severity === "warning")) return "warning";
  return undefined;
}

/** A ledger setting's value in effect, in words. */
function settingText(s: LedgerSettings, name: OptionName): string {
  switch (name) {
    case "timezone":
      return s.timezone;
    case "pad-account":
      return s.padAccount ?? t("options.none");
    case "week-start":
      return t(`options.weekStart.${s.weekStart}`);
    case "strict":
      return s.strict.length === 0
        ? t("options.none")
        : s.strict.map((k) => t(`options.strict.${k}`)).join(", ");
    case "income-expense":
      return s.incomeExpenseRoot ?? t("options.none");
    case "decimal-mark":
      return s.decimalMark;
    case "group-mark":
      return s.groupMark ?? t("options.groupMark.none");
  }
}

/** Ledger text, colored as the editor colors it; with `hide`, its numbers as `HIDDEN`. */
export function highlighted(pre: HTMLElement, text: string, hide: boolean): void {
  text.split("\n").forEach((line, i) => {
    if (i > 0) pre.append("\n");
    let at = 0;
    for (const tok of tokens(line)) {
      if (tok.from > at) pre.append(line.slice(at, tok.from));
      const written = line.slice(tok.from, tok.to);
      createSpan(pre, {
        cls: `hueke-tok-${tok.type}`,
        text: hide && tok.type === "number" ? HIDDEN : written,
      });
      at = tok.to;
    }
    if (at < line.length) pre.append(line.slice(at));
  });
}
