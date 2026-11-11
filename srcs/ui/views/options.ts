// The ledger settings dialog: the settings the ledger's root file writes (hueke
// docs/core/settings.md), one row each. A change is written at once: Core's `setOption` gives the
// text patches, the platform applies them to the root file and reloads. Until the ledger is
// loaded again the controls are disabled, so no change is made from the old text.

import { setOption, type Diagnostic } from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import {
  numberExample,
  optionStates,
  type OptionName,
  type OptionState,
} from "../../ledger/options";
import { diagnosticPlace, placeOf, placeText } from "../../ledger/place";
import { createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { accountItems } from "./conditions";
import { linkTo } from "./controls";
import type { PageContext, PopupContent } from "./page";
import { choicePicker } from "./pickers/choice";

const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
const STRICT_KINDS = ["account", "commodity", "entity"] as const;
const DEFAULT_MERGED_ROOT = "IncomeExpenses";

const NAMES: Readonly<Record<OptionName, MessageKey>> = {
  timezone: "options.timezone",
  "pad-account": "options.padAccount",
  "week-start": "options.weekStart",
  strict: "options.strict",
  "income-expense": "options.incomeExpense",
  "decimal-mark": "options.decimalMark",
  "group-mark": "options.groupMark",
};

/**
 * The rows, each a setting or settings set together, with its name and description: the two
 * marks of numbers share a row, as they decide together how a number is written.
 */
const ROWS: readonly (readonly [readonly OptionName[], MessageKey, MessageKey])[] = [
  [["timezone"], "options.timezone", "options.timezone.desc"],
  [["pad-account"], "options.padAccount", "options.padAccount.desc"],
  [["week-start"], "options.weekStart", "options.weekStart.desc"],
  [["strict"], "options.strict", "options.strict.desc"],
  [["income-expense"], "options.incomeExpense", "options.incomeExpense.desc"],
  [["decimal-mark", "group-mark"], "options.numberFormat", "options.numberFormat.desc"],
];

/** The time zones the platform knows, or none where it cannot list them. */
function timeZones(): readonly string[] {
  const intl = Intl as { supportedValuesOf?: (key: string) => string[] };
  try {
    return intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

export class LedgerOptions implements PopupContent {
  /** Set while a change is being written and the ledger has not loaded again. */
  #busy = false;
  /** Why the last change was not written, by setting. */
  readonly #errors = new Map<OptionName, string>();
  /** Said once at the top, such as that the file had changed. */
  #notice: string | undefined;

  title(): string {
    return t("options.title");
  }

  render(c: PageContext, el: HTMLElement): void {
    const body = createDiv(el, { cls: `hueke-options${this.#busy ? " is-busy" : ""}` });
    createDiv(body, { cls: "hueke-options-root", text: c.root });
    if (this.#busy) createDiv(body, { cls: "hueke-options-notice", text: t("options.writing") });
    else if (this.#notice !== undefined)
      createDiv(body, { cls: "hueke-options-notice hueke-error", text: this.#notice });
    const states = new Map(optionStates(c.ledger, c.diagnostics).map((x) => [x.name, x]));
    for (const [names, name, desc] of ROWS) {
      const shown = names.flatMap((n) => {
        const state = states.get(n);
        return state ? [state] : [];
      });
      this.#row(c, body, shown, name, desc);
    }
  }

  /**
   * One row: the name, the description and the control. A row of one setting marks it in its
   * head; a row of several gives each its own line with its name and marks.
   */
  #row(
    c: PageContext,
    parent: HTMLElement,
    states: readonly OptionState[],
    name: MessageKey,
    desc: MessageKey,
  ): void {
    const row = createDiv(parent, { cls: "hueke-option" });
    const head = createDiv(row, { cls: "hueke-option-head" });
    createSpan(head, { cls: "hueke-option-name", text: t(name) });
    const [only] = states;
    const single = states.length === 1 && only !== undefined;
    if (single) this.#marks(c, head, only);
    createDiv(row, { cls: "hueke-option-desc", text: this.#desc(c, only?.name, desc) });
    const control = createDiv(row, { cls: "hueke-option-control" });
    if (single) this.#control(c, control, only);
    else
      for (const state of states) {
        const part = createDiv(control, { cls: "hueke-option-part" });
        createSpan(part, { cls: "hueke-option-part-name", text: t(NAMES[state.name]) });
        this.#control(c, part, state);
        this.#marks(c, part, state);
      }
    for (const state of states) {
      const error = this.#errors.get(state.name);
      if (error !== undefined) createDiv(row, { cls: "hueke-error", text: error });
      for (const d of state.diagnostics) this.#diagnostic(c, row, d);
    }
  }

  /**
   * Whether a setting is written: "default" when it is not; else where it is written, its first
   * writing in the root file (the one a change rewrites), at the right, and the reset button.
   */
  #marks(c: PageContext, el: HTMLElement, state: OptionState): void {
    if (state.written === undefined) {
      createSpan(el, { cls: "hueke-option-default", text: t("options.default") });
      return;
    }
    const [span] = state.spans;
    if (span) {
      const place = placeOf(c.ledger, c.root, span);
      linkTo(createSpan(el, { cls: "hueke-option-source", text: placeText(place) }), c.host, place);
    }
    const reset = createEl(el, "button", {
      cls: "clickable-icon hueke-option-reset",
      attr: { "aria-label": t("options.reset") },
    });
    reset.disabled = this.#busy;
    icon(reset, "rotate-ccw");
    reset.addEventListener("click", () => {
      void this.#set(c, state.name, undefined);
    });
  }

  #desc(c: PageContext, name: OptionName | undefined, key: MessageKey): string {
    if (name === "strict" && c.host.settings().strict) return t("options.strict.plugin");
    const { decimalMark, groupMark } = c.ledger.settings;
    return t(key, { example: numberExample(decimalMark, groupMark) });
  }

  #diagnostic(c: PageContext, parent: HTMLElement, d: Diagnostic): void {
    const line = createDiv(parent, { cls: `hueke-option-diagnostic hueke-${d.severity}` });
    line.textContent = `${d.code}: ${d.message}`;
    linkTo(line, c.host, diagnosticPlace(c.ledger, d));
  }

  #control(c: PageContext, el: HTMLElement, state: OptionState): void {
    const settings = c.ledger.settings;
    const set = (value: string | undefined): void => {
      void this.#set(c, state.name, value);
    };
    const single = (
      items: Parameters<typeof choicePicker>[1]["items"],
      value: string | undefined,
      placeholder: string,
    ): void => {
      choicePicker(el, {
        items,
        selected: value === undefined ? [] : [value],
        placeholder,
        single: true,
        label: (id) => id,
        onChange: (selected) => {
          set(selected[0]);
        },
      });
    };
    switch (state.name) {
      case "timezone": {
        const zones = timeZones();
        const all = zones.includes(settings.timezone) ? zones : [settings.timezone, ...zones];
        single(
          all.map((z) => ({ id: z, label: z })),
          settings.timezone,
          t("picker.choose"),
        );
        return;
      }
      case "pad-account":
        single(accountItems(c.ledger), settings.padAccount, t("options.none"));
        return;
      case "week-start":
        this.#select(
          el,
          settings.weekStart,
          WEEKDAYS.map((w) => [w, t(`options.weekStart.${w}`)] as const),
          set,
        );
        return;
      case "strict":
        this.#strict(c, el, set);
        return;
      case "income-expense":
        this.#incomeExpense(el, state, set);
        return;
      case "decimal-mark":
        this.#select(
          el,
          settings.decimalMark,
          [
            [".", "."],
            [",", ","],
          ],
          set,
        );
        return;
      case "group-mark":
        this.#select(
          el,
          settings.groupMark ?? "none",
          [
            [",", ","],
            [".", "."],
            ["'", "'"],
            ["none", t("options.groupMark.none")],
          ],
          set,
        );
        return;
    }
  }

  #select(
    el: HTMLElement,
    value: string,
    options: readonly (readonly [string, string])[],
    set: (value: string) => void,
  ): void {
    const select = createEl(el, "select", { cls: "dropdown" });
    for (const [v, text] of options) createEl(select, "option", { value: v, text });
    select.value = value;
    select.disabled = this.#busy;
    select.addEventListener("change", () => {
      set(select.value);
    });
  }

  /** A box for each kind; none checked removes the setting. Strict mode of the platform covers all. */
  #strict(c: PageContext, el: HTMLElement, set: (value: string | undefined) => void): void {
    const forced = c.host.settings().strict;
    const chosen = new Set<string>(c.ledger.settings.strict);
    for (const kind of STRICT_KINDS) {
      const label = createEl(el, "label", { cls: "hueke-field hueke-toggle" });
      const input = createEl(label, "input", { type: "checkbox" });
      input.checked = forced || chosen.has(kind);
      input.disabled = forced || this.#busy;
      createSpan(label, { text: t(`options.strict.${kind}`) });
      input.addEventListener("change", () => {
        if (input.checked) chosen.add(kind);
        else chosen.delete(kind);
        const kinds = STRICT_KINDS.filter((k) => chosen.has(k));
        set(kinds.length === 0 ? undefined : kinds.join(", "));
      });
    }
  }

  /**
   * A switch, and the merged root's name, written when it is committed; empty is the default
   * name. What is written shows even when Core did not take it, such as a name already taken.
   */
  #incomeExpense(
    el: HTMLElement,
    state: OptionState,
    set: (value: string | undefined) => void,
  ): void {
    const written = state.written?.split(/\s+/);
    const on = written?.[0] === "on";
    const name = on ? (written[1] ?? "") : "";
    const label = createEl(el, "label", { cls: "hueke-field hueke-toggle" });
    const toggle = createEl(label, "input", { type: "checkbox" });
    toggle.checked = on;
    toggle.disabled = this.#busy;
    createSpan(label, { text: t("options.incomeExpense.on") });
    const input = createEl(el, "input", {
      type: "text",
      value: name,
      placeholder: DEFAULT_MERGED_ROOT,
      attr: { "aria-label": t("options.incomeExpense.name") },
    });
    input.disabled = !on || this.#busy;
    const value = (): string => {
      const text = input.value.trim();
      return text === "" ? "on" : `on ${text}`;
    };
    toggle.addEventListener("change", () => {
      set(toggle.checked ? value() : undefined);
    });
    input.addEventListener("change", () => {
      set(value());
    });
  }

  /**
   * Writes one setting: Core's patches to the root file, then the reload, during which the
   * controls stay disabled. A value Core refuses is not written; its reason shows on the row.
   */
  async #set(c: PageContext, name: OptionName, value: string | undefined): Promise<void> {
    if (this.#busy) return;
    this.#notice = undefined;
    let patches;
    try {
      patches = setOption(c.ledger, name, value);
    } catch (e) {
      this.#errors.set(name, e instanceof Error ? e.message : String(e));
      c.redraw();
      return;
    }
    this.#errors.delete(name);
    if (patches.length === 0) {
      c.redraw();
      return;
    }
    const base = c.ledger.data.get(c.root)?.text ?? "";
    this.#busy = true;
    c.redraw();
    try {
      const result = await c.host.applyPatches(c.root, base, patches);
      if (result === "changed") this.#notice = t("options.changed");
    } catch (e) {
      this.#notice = e instanceof Error ? e.message : String(e);
    } finally {
      this.#busy = false;
    }
    c.redraw();
  }
}
