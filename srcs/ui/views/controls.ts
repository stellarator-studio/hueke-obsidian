// Small form controls and table cells the views share.

import type { Amount, Diagnostic, Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import type { Presenter } from "../../ledger/display";
import { commodityTitle } from "../../ledger/format";
import { diagnosticPlace, placeText, type Place } from "../../ledger/place";
import { timeZones, withoutZones, zoneName, type Time } from "../../ledger/timeline";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import type { Host } from "../host";
import { icon } from "../icons";

/** A labelled text field; `onChange` runs when the text is committed (Enter or leaving it). */
export function textField(
  parent: HTMLElement,
  label: string,
  value: string,
  placeholder: string,
  onChange: (value: string) => void,
): HTMLInputElement {
  const field = createEl(parent, "label", { cls: "hueke-field" });
  createSpan(field, { text: label });
  const input = createEl(field, "input", { type: "text", value, placeholder });
  input.addEventListener("change", () => {
    onChange(input.value);
  });
  return input;
}

export function toggleField(
  parent: HTMLElement,
  label: string,
  value: boolean,
  onChange: (value: boolean) => void,
): void {
  const field = createEl(parent, "label", { cls: "hueke-field hueke-toggle" });
  const input = createEl(field, "input", { type: "checkbox" });
  input.checked = value;
  createSpan(field, { text: label });
  input.addEventListener("change", () => {
    onChange(input.checked);
  });
}

/**
 * A row of tabs, `[value, text]` each, the `current` one marked; clicking another runs `choose`
 * with its value.
 */
export function tabStrip(
  parent: HTMLElement,
  tabs: readonly (readonly [string, string])[],
  current: string,
  choose: (value: string) => void,
): HTMLElement {
  const strip = createDiv(parent, { cls: "hueke-tabs", attr: { role: "tablist" } });
  for (const [value, text] of tabs) {
    const on = value === current;
    const tab = createEl(strip, "button", {
      cls: on ? "is-active" : "",
      text,
      attr: { role: "tab", "aria-selected": String(on) },
    });
    tab.addEventListener("click", () => {
      if (!on) choose(value);
    });
  }
  return strip;
}

/** A filter that is set, as a chip with × that removes it. */
export function filterChip(parent: HTMLElement, text: string, onRemove: () => void): void {
  const chip = createSpan(parent, { cls: "hueke-chip hueke-filter-chip", text });
  const remove = createSpan(chip, {
    cls: "hueke-chip-remove",
    text: "×",
    attr: { "aria-label": t("filter.remove") },
  });
  activatable(remove, onRemove, "button");
}

/** A button with a text. */
export function button(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
  const b = createEl(parent, "button", { text });
  b.addEventListener("click", onClick);
  return b;
}

/** A button showing only an icon, named by `label` for screen readers and as its tooltip. */
export function iconButton(
  parent: HTMLElement,
  name: string,
  label: string,
  onClick: (e: MouseEvent) => void,
  cls = "",
): HTMLButtonElement {
  const b = createEl(parent, "button", {
    cls: cls === "" ? "clickable-icon" : `clickable-icon ${cls}`,
    attr: { "aria-label": label },
  });
  icon(b, name);
  b.addEventListener("click", onClick);
  return b;
}

/** A table cell with one amount per line, right-aligned, shown as for `account`. */
export function amountsCell(
  row: HTMLElement,
  show: Presenter,
  amounts: readonly Amount[],
  account?: string,
): HTMLElement {
  const cell = createEl(row, "td", { cls: "hueke-amount" });
  amounts.forEach((a, i) => {
    if (i > 0) createEl(cell, "br");
    amountText(cell, show, a, account);
  });
  return cell;
}

/** A fraction in amount text: a numerator and a denominator, each digits with any marks. */
const FRACTION = /(\d[\d.,']*)\/(\d[\d.,']*)/g;

/**
 * A commodity code ending a line of amount text, after its value (a digit, a closing parenthesis,
 * the asterisks of a hidden amount, or the unit of a large figure in short, such as `萬` or `M`):
 * `NTD` in `-1,234 NTD` and in `1,234.6萬 NTD`. A commodity written through its format, such as
 * `$1,234`, has none. The value's last character is matched as well, not looked behind at: iOS
 * before 16.4 cannot read a lookbehind, and one keeps the whole plugin from loading.
 */
const UNIT = /([\d)*KMBT萬億兆]) ([^\s\d()][^\s()]*)$/gmu;

/**
 * Writes amount text into `el`: each commodity code after a value small and muted, not in the
 * amount's color, as a group ledger's table writes it; each fraction in small type, numerator
 * over denominator, as `333 ¹⁄₃`; the rest as it is, line breaks included.
 */
export function amountInto(el: HTMLElement, text: string): void {
  let at = 0;
  for (const m of text.matchAll(UNIT)) {
    const [, last = "", unit = ""] = m;
    fractionsInto(el, text.slice(at, m.index + last.length));
    el.append(" ");
    createSpan(el, { cls: "hueke-unit", text: unit });
    at = m.index + m[0].length;
  }
  fractionsInto(el, text.slice(at));
}

/** Writes text into `el`, each fraction in it in small type, numerator over denominator. */
function fractionsInto(el: HTMLElement, text: string): void {
  let at = 0;
  for (const m of text.matchAll(FRACTION)) {
    el.append(text.slice(at, m.index));
    const f = createSpan(el, { cls: "hueke-fraction" });
    createEl(f, "sup", { text: m[1] ?? "" });
    f.append("⁄");
    createEl(f, "sub", { text: m[2] ?? "" });
    at = m.index + m[0].length;
  }
  el.append(text.slice(at));
}

/**
 * An amount shown as for `account`, marked when it reads as negative: a span, or a `div` on a
 * line of its own; `cls` adds classes, such as `hueke-amount`. A rounded amount shows its exact
 * value on hover.
 */
export function amountText(
  parent: HTMLElement,
  show: Presenter,
  amount: Amount,
  account?: string,
  o: { readonly tag?: "span" | "div"; readonly cls?: string } = {},
): HTMLElement {
  const negative = show.negative(amount, account) ? "hueke-negative" : "";
  const exact = show.exact(amount, account);
  const el = createEl(parent, o.tag ?? "span", {
    cls: `${o.cls ?? ""} ${negative}`,
    ...(exact !== undefined && { attr: { title: exact } }),
  });
  amountInto(el, show.amount(amount, account));
  return el;
}

/** Adds label–value pairs to a definition list; a value can also be drawn by `fill`. */
export function factList(
  dl: HTMLElement,
): (label: string, value: string | undefined, fill?: (dd: HTMLElement) => void) => void {
  return (label, value, fill) => {
    if (value === undefined && !fill) return;
    createEl(dl, "dt", { text: label });
    const dd = createEl(dl, "dd");
    if (value !== undefined) amountInto(dd, value);
    fill?.(dd);
  };
}

/** A dialog's title: what it is of, small and faint, then its subject. */
export function dialogHeading(el: HTMLElement, what: string, subject: string): void {
  el.textContent = "";
  createSpan(el, { cls: "hueke-dialog-context", text: `${what} |` });
  createSpan(el, { cls: "hueke-dialog-subject", text: subject });
}

type Fact = ReturnType<typeof factList>;

/**
 * Where something is declared, which opens the file there; without a place, `undeclared`, and what
 * `declare` does, such as opening the form that declares it.
 */
export function declaredFact(
  fact: Fact,
  host: Host,
  label: string,
  place: Place | undefined,
  undeclared: string,
  declare: () => void,
): void {
  if (place)
    fact(label, undefined, (dd) => {
      linkTo(createSpan(dd, { text: placeText(place) }), host, place);
    });
  else
    fact(label, undefined, (dd) => {
      dd.append(`${undeclared} · `);
      activatable(createSpan(dd, { cls: "hueke-link", text: t("declare.add") }), declare);
    });
}

/** Metadata, a line for each key; nothing for none. */
export function metadataFact(
  fact: Fact,
  label: string,
  meta: Readonly<Record<string, string>>,
): void {
  const entries = Object.entries(meta);
  if (entries.length > 0)
    fact(label, undefined, (dd) => {
      for (const [key, value] of entries) createDiv(dd, { text: `${key}: ${value}` });
    });
}

/** A time zone as a chip, `Tokyo`, with its full name as the tooltip. */
export function zoneChip(parent: HTMLElement, zone: string): HTMLElement {
  return createSpan(parent, {
    cls: "hueke-chip hueke-zone",
    text: zoneName(zone),
    attr: { title: zone },
  });
}

/** A time in a fact: a chip per zone other than the ledger's, then the time without its zones. */
export function timeFact(dd: HTMLElement, time: Time, ledger: Hueke): void {
  for (const zone of timeZones(ledger, time)) zoneChip(dd, zone);
  dd.append(withoutZones(time.literal));
}

/** An entity as a chip shows it. */
export interface ChipEntity {
  readonly text: string; // as shown: "@" with a display name, else "@NAT"
  /** A display name, as the chip's second part, after `text`. */
  readonly name?: string;
  /** The full text, as a tooltip, such as the reference as written. */
  readonly title?: string;
  readonly onOpen?: () => void;
}

/** An entity as a chip, such as `@alice`; one with `onOpen` opens the entity on click. */
export function entityChip(parent: HTMLElement, e: ChipEntity): HTMLElement {
  const chip = createSpan(parent, {
    cls: `hueke-chip hueke-entity${e.name !== undefined ? " is-named" : ""}`,
    ...(e.title !== undefined && { attr: { title: e.title } }),
  });
  if (e.name === undefined) chip.textContent = e.text;
  else {
    createSpan(chip, { cls: "hueke-chip-mark", text: e.text });
    createSpan(chip, { cls: "hueke-chip-name", text: e.name });
  }
  const open = e.onOpen;
  if (!open) return chip;
  chip.classList.add("hueke-link");
  // A chip on a card or a row opens the entity, not what it is on.
  activatable(chip, open, "link", { inside: true });
  return chip;
}

/** Makes an element open its source place on click. */
export function linkTo(e: HTMLElement, host: Host, place: Place | undefined): void {
  if (!place) return;
  e.classList.add("hueke-link");
  e.setAttribute("title", placeText(place));
  activatable(e, () => {
    host.reveal(place);
  });
}

/** A diagnostic on a line of its own, `code: message`, leading to where it is in the files. */
export function diagnosticLine(
  parent: HTMLElement,
  host: Host,
  ledger: Hueke,
  d: Diagnostic,
): void {
  const line = createDiv(parent, { cls: `hueke-option-diagnostic hueke-${d.severity}` });
  line.textContent = `${d.code}: ${d.message}`;
  linkTo(line, host, diagnosticPlace(ledger, d));
}

/** A column's header: its text, or its text with a tooltip. */
type Header = string | { readonly text: string; readonly title: string };

/** A table with a header row; returns its body. */
export function table(
  parent: HTMLElement,
  headers: readonly Header[],
  cls = "",
  /** Columns of figures, by index: their headers are right-aligned like their cells. */
  figures: readonly number[] = [],
): HTMLElement {
  // Wide tables scroll sideways on their own instead of widening the view.
  const t = createEl(createDiv(parent, { cls: "hueke-table-wrap" }), "table", {
    cls: `hueke-table ${cls}`,
  });
  const head = createEl(createEl(t, "thead"), "tr");
  headers.forEach((h, i) => {
    const { text, title } = typeof h === "string" ? { text: h, title: undefined } : h;
    createEl(head, "th", {
      text,
      cls: figures.includes(i) ? "hueke-figure-head" : "",
      ...(title !== undefined && { attr: { title } }),
    });
  });
  return createEl(t, "tbody");
}

/**
 * The commodity a chart is drawn in, as a menu button over it that switches to another of
 * `choices`; none when there is only one. The button shows the code; the menu, each code with its
 * display name, on one line. The button starts with a coins icon. A choice `named` names, such
 * as every commodity converted, shows that name, and after it, small, its `sub`.
 */
export function commodityMenu(
  host: Host,
  ledger: Hueke,
  el: HTMLElement,
  choices: readonly string[],
  current: string | undefined,
  onSwitch: (commodity: string) => void,
  /** The name of a choice that is not a commodity, such as every commodity converted. */
  named: (choice: string) => { readonly text: string; readonly sub?: string } | undefined = () =>
    undefined,
): void {
  if (choices.length < 2 || current === undefined) return;
  const button = createEl(createDiv(el, { cls: "hueke-chart-commodity" }), "button", {
    cls: "hueke-menu-button",
    attr: { "aria-label": t("page.commodity"), "aria-haspopup": "menu" },
  });
  icon(createSpan(button, { cls: "hueke-menu-icon" }), "coins");
  const name = named(current);
  createSpan(button, { text: name?.text ?? current });
  if (name?.sub !== undefined) createSpan(button, { cls: "hueke-unit", text: name.sub });
  icon(createSpan(button, { cls: "hueke-menu-chevron" }), "chevron-down");
  button.addEventListener("click", () => {
    host.showMenu(
      choices.map((x) => ({
        title:
          ((n) => (n ? [n.text, n.sub].filter((v) => v !== undefined).join(" · ") : undefined))(
            named(x),
          ) ?? commodityTitle(ledger, x),
        icon: "coins",
        checked: x === current,
        onClick: () => {
          onSwitch(x);
        },
      })),
      button,
    );
  });
}
