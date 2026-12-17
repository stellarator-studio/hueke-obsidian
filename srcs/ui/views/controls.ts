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
  options: { readonly list?: string } = {},
): HTMLInputElement {
  const field = createEl(parent, "label", { cls: "hueke-field" });
  createSpan(field, { text: label });
  const input = createEl(field, "input", { type: "text", value, placeholder });
  if (options.list !== undefined) input.setAttribute("list", options.list);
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

export function selectField(
  parent: HTMLElement,
  label: string,
  value: string,
  options: readonly (readonly [string, string])[],
  onChange: (value: string) => void,
): void {
  const field = createEl(parent, "label", { cls: "hueke-field" });
  createSpan(field, { text: label });
  const select = createEl(field, "select", { cls: "dropdown" });
  for (const [v, text] of options) createEl(select, "option", { value: v, text });
  select.value = value;
  select.addEventListener("change", () => {
    onChange(select.value);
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

/**
 * An amount shown as for `account`, marked when it reads as negative: a span, or a `div` on a
 * line of its own; `cls` adds classes, such as `hueke-amount`.
 */
export function amountText(
  parent: HTMLElement,
  show: Presenter,
  amount: Amount,
  account?: string,
  o: { readonly tag?: "span" | "div"; readonly cls?: string } = {},
): HTMLElement {
  const negative = show.negative(amount, account) ? "hueke-negative" : "";
  return createEl(parent, o.tag ?? "span", {
    cls: `${o.cls ?? ""} ${negative}`,
    text: show.amount(amount, account),
  });
}

/** Adds label–value pairs to a definition list; a value can also be drawn by `fill`. */
export function factList(
  dl: HTMLElement,
): (label: string, value: string | undefined, fill?: (dd: HTMLElement) => void) => void {
  return (label, value, fill) => {
    if (value === undefined && !fill) return;
    createEl(dl, "dt", { text: label });
    const dd = createEl(dl, "dd");
    if (value !== undefined) dd.textContent = value;
    fill?.(dd);
  };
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
  chip.addEventListener("click", (ev) => {
    ev.stopPropagation();
    open();
  });
  return chip;
}

/** Makes an element open its source place on click. */
export function linkTo(e: HTMLElement, host: Host, place: Place | undefined): void {
  if (!place) return;
  e.classList.add("hueke-link");
  e.setAttribute("title", placeText(place));
  e.addEventListener("click", () => {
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

/** A table with a header row; returns its body. */
export function table(
  parent: HTMLElement,
  headers: readonly string[],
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
    createEl(head, "th", { text: h, cls: figures.includes(i) ? "hueke-figure-head" : "" });
  });
  return createEl(t, "tbody");
}

/**
 * The commodity a chart is drawn in, as a menu button over it that switches to another of
 * `choices`; none when there is only one. The button shows the code; the menu, each code with its
 * display name.
 */
export function commodityMenu(
  host: Host,
  ledger: Hueke,
  el: HTMLElement,
  choices: readonly string[],
  current: string | undefined,
  onSwitch: (commodity: string) => void,
): void {
  if (choices.length < 2 || current === undefined) return;
  const button = createEl(createDiv(el, { cls: "hueke-chart-commodity" }), "button", {
    cls: "hueke-menu-button",
    text: current,
    attr: { "aria-label": t("page.commodity"), "aria-haspopup": "menu" },
  });
  icon(createSpan(button, { cls: "hueke-menu-chevron" }), "chevron-down");
  button.addEventListener("click", () => {
    host.showMenu(
      choices.map((x) => ({
        title: commodityTitle(ledger, x),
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
