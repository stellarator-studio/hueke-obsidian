// A donut of shares in SVG, with its legend. The amounts are written by the caller with its presenter;
// only the percentages are worked out here.

import { HIDDEN } from "../../../ledger/display";
import { activatable, createDiv, createSpan } from "../../dom";
import { amountInto } from "../controls";
import { SVG } from "./canvas";
import { toNumber } from "./numbers";

export interface Slice {
  readonly name: string;
  /** The size of the share, as a decimal string; only shares above zero are drawn. */
  readonly value: string;
  /** The amount as shown, for the legend and the tooltip. */
  readonly text: string;
  readonly negative: boolean;
  /** Classes for the amount in the legend, such as a rise's color, in place of `negative`'s. */
  readonly amountCls?: string;
  /** The class that sets the color, such as "hueke-slice-0". */
  readonly cls: string;
  /** A chip after the name in the legend, saying what kind of share it is, such as a tag. */
  readonly chip?: string;
  readonly onOpen?: () => void;
}

const DONUT = 140; // diameter
const RING = 22; // ring width
const SLICE_GAP = 2; // surface gap between slices, along the ring

/**
 * A donut of shares with a figure in the hole, and a legend with each share's amount and
 * percentage, the percentages written as hidden amounts are when `hidden`. Shares at or below
 * zero have no slice; the legend still lists them.
 */
export function donutChart(
  el: HTMLElement,
  slices: readonly Slice[],
  center: { readonly label: string; readonly text: string },
  hidden = false,
): void {
  const share = (n: number, total: number): string => (hidden ? HIDDEN : percent(n, total));
  const numbers = slices.map((s) => Math.max(0, toNumber(s.value)));
  const total = numbers.reduce((a, b) => a + b, 0);
  const wrap = createDiv(el, { cls: "hueke-donut" });
  const figure = createDiv(wrap, { cls: "hueke-donut-figure" });
  const doc = el.ownerDocument;
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(DONUT)} ${String(DONUT)}`);
  svg.setAttribute("width", String(DONUT));
  svg.setAttribute("height", String(DONUT));
  svg.setAttribute("class", "hueke-donut-svg");
  const r = (DONUT - RING) / 2;
  const length = 2 * Math.PI * r;
  const ring = (cls: string, dash?: string, offset?: number): SVGElement => {
    const c = doc.createElementNS(SVG, "circle");
    c.setAttribute("cx", String(DONUT / 2));
    c.setAttribute("cy", String(DONUT / 2));
    c.setAttribute("r", String(r));
    c.setAttribute("stroke-width", String(RING));
    c.setAttribute("class", cls);
    if (dash !== undefined) c.setAttribute("stroke-dasharray", dash);
    if (offset !== undefined) c.setAttribute("stroke-dashoffset", String(offset));
    svg.appendChild(c);
    return c;
  };
  ring("hueke-donut-track");
  // Slices clockwise from the top; each leaves a small gap after it when there are several.
  const drawn = numbers.filter((n) => n > 0).length;
  let start = 0;
  slices.forEach((s, i) => {
    const n = numbers[i] ?? 0;
    if (n <= 0 || total <= 0) return;
    const arc = (n / total) * length;
    const visible = drawn > 1 ? Math.max(arc - SLICE_GAP, 0.5) : arc;
    const slice = ring(
      `hueke-donut-slice ${s.cls}`,
      `${String(visible)} ${String(length - visible)}`,
      -start,
    );
    const title = doc.createElementNS(SVG, "title");
    title.textContent = `${s.name} ${s.text} (${share(n, total)})`;
    slice.appendChild(title);
    start += arc;
  });
  figure.appendChild(svg);
  const hole = createDiv(figure, { cls: "hueke-donut-hole" });
  createDiv(hole, { cls: "hueke-sub", text: center.label });
  // The total on one line, smaller the longer it is, so it stays inside the hole.
  const totalEl = createDiv(hole, { cls: "hueke-donut-total", text: center.text });
  totalEl.style.fontSize = `${String(holeFont(center.text))}px`;

  const legend = createDiv(wrap, { cls: "hueke-donut-legend" });
  slices.forEach((s, i) => {
    const row = createDiv(legend, { cls: "hueke-donut-row" });
    createSpan(row, { cls: `hueke-chart-swatch ${s.cls}` });
    // The name, cut short when long, and after it the share's chip, which stays whole.
    const cell = createSpan(row, { cls: "hueke-donut-name-cell" });
    const name = createSpan(cell, { cls: "hueke-donut-name", text: s.name });
    if (s.chip !== undefined)
      createSpan(cell, { cls: "hueke-chip hueke-donut-chip", text: s.chip });
    const open = s.onOpen;
    if (open) onActivate(name, open);
    amountInto(
      createSpan(row, {
        cls: `hueke-amount${s.amountCls ?? (s.negative ? " hueke-negative" : "")}`,
      }),
      s.text,
    );
    const n = numbers[i] ?? 0;
    createSpan(row, {
      cls: "hueke-donut-percent",
      text: n > 0 && total > 0 ? share(n, total) : "—",
    });
  });
}

/** The width inside a donut's hole for its total, and the largest and least font for it. */
const HOLE = { width: 84, most: 16, least: 9 };

/** The font size, in pixels, that keeps a donut's total on one line inside its hole. */
function holeFont(text: string): number {
  const size = HOLE.width / (Math.max(text.length, 1) * 0.6);
  return Math.max(HOLE.least, Math.min(HOLE.most, Math.floor(size)));
}

/** Makes an element act as a button, styled as a link. */
function onActivate(e: HTMLElement, run: () => void): void {
  e.classList.add("hueke-link");
  activatable(e, run, "button");
}

/** A share as a whole percentage, or with one decimal below 1%. */
function percent(n: number, total: number): string {
  const p = (n / total) * 100;
  return `${p < 1 ? p.toFixed(1) : Math.round(p).toString()}%`;
}
