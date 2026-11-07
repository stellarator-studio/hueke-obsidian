// Small form controls and table cells the views share.

import type { Amount } from "@hueke/hueke";
import { t } from "../../i18n";
import { PERIOD_LENGTHS, type Bucket } from "../../ledger/dashboard";
import type { Presenter } from "../../ledger/display";
import { placeText, type Place } from "../../ledger/place";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import type { Host } from "../host";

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
 * A dropdown inside a sentence: `sentence` holds "{value}" where the dropdown goes, such as
 * "By {value}" or "以 {value} 為週期".
 */
export function sentenceSelect(
  parent: HTMLElement,
  sentence: string,
  value: string,
  options: readonly (readonly [string, string])[],
  onChange: (value: string) => void,
): void {
  const field = createEl(parent, "label", { cls: "hueke-field hueke-sentence" });
  const [before = "", after = ""] = sentence.split("{value}");
  if (before.trim() !== "") createSpan(field, { text: before.trim() });
  const select = createEl(field, "select", { cls: "dropdown" });
  for (const [v, text] of options) createEl(select, "option", { value: v, text });
  select.value = value;
  select.addEventListener("change", () => {
    onChange(select.value);
  });
  if (after.trim() !== "") createSpan(field, { text: after.trim() });
}

/** The period length as a sentence, "Period: [month]", among the lengths the charts offer. */
export function bucketSelect(
  parent: HTMLElement,
  bucket: Bucket,
  choose: (bucket: Bucket) => void,
): void {
  sentenceSelect(
    parent,
    t("overview.bucket"),
    bucket,
    PERIOD_LENGTHS.map((b) => [b, t(`bucket.${b}`)] as const),
    (v) => {
      choose(PERIOD_LENGTHS.find((b) => b === v) ?? "month");
    },
  );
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

/** An entity as a chip, such as `@alice`, that runs `open` on click. */
export function entityChip(parent: HTMLElement, text: string, open: () => void): HTMLElement {
  const chip = createSpan(parent, { cls: "hueke-chip hueke-entity hueke-link", text });
  chip.addEventListener("click", open);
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
