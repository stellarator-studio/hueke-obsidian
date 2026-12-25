// The group table of a group ledger, the query tab's cost split view when its group
// `shared:<name>` is the one tag chosen: one row per group transaction under a row per day, with
// what the group spent and each member's position from it, and the totals; all from Core
// (`GroupLedger.rows`, `positions`, `spending`).

import type { Amount } from "@hueke/hueke";
import { t } from "../../../i18n";
import { weekdayOf } from "../../../ledger/calendar";
import { entityList } from "../../../ledger/entities";
import { groupDays, groupOfTag, groupRowDiagnostics } from "../../../ledger/groups";
import { commodityIndex } from "../../../ledger/memo";
import { placeOf } from "../../../ledger/place";
import { activatable, createDiv, createEl, createSpan } from "../../dom";
import { entityLink } from "../../host";
import { amountTone, tonedText, toneClasses } from "../figures";
import { DAY } from "../timeline";
import { amountInto } from "../controls";
import type { PageContext } from "../context";

/** Commodities written without their code: the one a row's spending is in. */
type Omit = ReadonlySet<string>;

/**
 * The group table of the group ledger whose group is `key`, the same at every width: rows under a
 * row per day; the first column, which stays on the left and is as wide as its contents within
 * bounds, is what the group spent, with the time of day if written and the description under it
 * in small text; then a column per member, its name opening that member. A member's figure in the
 * commodity of the row's spending leaves out its code. A row where every member comes to zero,
 * such as one paying for their own share only, says there is nothing to split; a row without
 * positions has a dash for each member and Core's diagnostics on that group transaction. A row
 * opens its converted transaction, or, without one, its place in the group ledger. A member who
 * comes to zero in all is written as 0. The header row stays under the view's pinned header while
 * the table passes under it, its first cell naming the day of the rows under it (`pinHeader`).
 * Nothing for another tag.
 */
export function groupTable(c: PageContext, el: HTMLElement, key: string): void {
  const g = groupOfTag(c.ledger, key);
  if (!g) return;
  const section = createDiv(el, { cls: "hueke-section hueke-group-table" });
  const names = new Map(entityList(c.ledger).map((e) => [e.id, e.name]));
  const members = g.positions.map((m) => m.entity);
  /** The header row: its first cell, then each member's name, which opens that member. */
  const header = (table: HTMLElement): HTMLElement => {
    const tr = createEl(createEl(table, "thead"), "tr");
    const first = createEl(tr, "th", { text: t("col.description") });
    for (const m of members) {
      const th = createEl(tr, "th", { cls: "hueke-figure-head" });
      const link = createSpan(th, {
        cls: "hueke-link",
        text: names.get(m) ?? m,
        attr: { title: m },
      });
      activatable(link, () => {
        c.open(entityLink(m));
      });
    }
    return first;
  };
  // The pinned copy of the header row, then the table, which scrolls sideways in its box and
  // keeps a header row of its own, out of sight, so its columns fit the names.
  const pin = createDiv(section, { cls: "hueke-group-pin" });
  const pinned = createEl(pin, "table", { cls: "hueke-table hueke-group-rows" });
  const label = header(pinned);
  const wrap = createDiv(section, { cls: "hueke-table-wrap" });
  const rows = createEl(wrap, "table", { cls: "hueke-table hueke-group-rows hueke-group-body" });
  header(rows);
  const body = createEl(rows, "tbody");
  for (const day of groupDays(g)) {
    const head = createEl(body, "tr", { cls: "hueke-group-day", attr: { "data-day": day.day } });
    dayLabel(cell(head), day.day);
    members.forEach(() => createEl(head, "td"));
    for (const { row, clock } of day.rows) {
      const tr = createEl(body, "tr");
      const what = cell(tr);
      const omit = omitted(row.spending);
      figures(c, what, row.spending, NONE, false);
      // The time of day, then the description.
      const sub = createDiv(what, { cls: "hueke-group-sub" });
      if (clock !== undefined) createSpan(sub, { cls: "hueke-group-clock", text: clock });
      if (row.description !== undefined) createSpan(sub, { text: row.description });
      if (row.positions?.length === 0 && row.spending.length > 0)
        createDiv(what, { cls: "hueke-group-note", text: t("group.nothingToSplit") });
      const found = row.positions === undefined ? groupRowDiagnostics(c.diagnostics, g, row) : [];
      for (const d of found)
        createDiv(what, {
          cls: `hueke-sub hueke-${d.severity}`,
          text: d.code,
          attr: { title: d.message },
        });
      for (const m of members) {
        const td = createEl(tr, "td");
        if (row.positions === undefined) createDiv(td, { cls: "hueke-amount", text: "—" });
        else figures(c, td, row.positions.find((p) => p.entity === m)?.amounts ?? [], omit, true);
      }
      const { converted } = row;
      activatable(tr, () => {
        if (converted !== undefined) c.popup({ kind: "transaction", id: converted });
        else {
          const place = placeOf(c.ledger, g.path, row.span);
          if (place) c.host.reveal(place);
        }
      });
    }
  }
  const total = createEl(body, "tr", { cls: "hueke-figure" });
  const totalWhat = cell(total);
  figures(c, totalWhat, g.spending, NONE, false);
  createDiv(totalWhat, { cls: "hueke-group-sub", text: t("group.total") });
  const omit = omitted(g.spending);
  for (const m of g.positions) {
    const td = createEl(total, "td");
    if (m.amounts.length === 0) createDiv(td, { cls: "hueke-amount", text: c.show.value(ZERO) });
    else figures(c, td, m.amounts, omit, true);
  }
  pinHeader({ pin, pinned, label, wrap, rows });
}

const ZERO: Amount = { value: "0", commodity: "" };

/** A day as its row and the pinned header write it: the date, then its weekday if a single day. */
function dayLabel(el: HTMLElement, day: string): void {
  createSpan(el, { cls: "hueke-group-date", text: day });
  if (DAY.test(day))
    createSpan(el, { cls: "hueke-group-weekday", text: t(`weekday.${weekdayOf(day)}`) });
}

/**
 * Keeps the pinned header row in step with the table: under the view's pinned header (the CSS
 * holds it there, `position: sticky`), its columns as wide as the table's, scrolled sideways as the
 * table is, and its first cell naming the day of the rows that have gone under it, or the column
 * when none has. Stops once the table is gone.
 */
function pinHeader(p: {
  readonly pin: HTMLElement;
  readonly pinned: HTMLElement;
  readonly label: HTMLElement;
  readonly wrap: HTMLElement;
  readonly rows: HTMLElement;
}): void {
  const { pin, pinned, label, wrap, rows } = p;
  const win = pin.ownerDocument.defaultView;
  if (!win) return;
  win.requestAnimationFrame(() => {
    const view = pin.closest<HTMLElement>(".hueke-view");
    if (!view) return;
    const bar = view.querySelector<HTMLElement>(".hueke-sticky");
    const fit = (): void => {
      pin.style.top = `${String(bar?.offsetHeight ?? 0)}px`;
      const first = rows.querySelector("tbody tr");
      const cells = first ? [...first.children] : [];
      const heads = [...pinned.querySelectorAll("th")];
      cells.forEach((td, i) => {
        const th = heads[i];
        if (!th) return;
        const width = `${String(td.getBoundingClientRect().width)}px`;
        th.style.width = width;
        th.style.minWidth = width;
        th.style.maxWidth = width;
      });
      pinned.style.width = `${String(rows.getBoundingClientRect().width)}px`;
    };
    let shown: string | undefined;
    const day = (): void => {
      const bottom = pin.getBoundingClientRect().bottom;
      let current: string | undefined;
      for (const tr of rows.querySelectorAll<HTMLElement>("tr.hueke-group-day")) {
        if (tr.getBoundingClientRect().top >= bottom - 1) break;
        current = tr.dataset.day;
      }
      if (current === shown) return;
      shown = current;
      label.replaceChildren();
      if (current === undefined) label.textContent = t("col.description");
      else dayLabel(label, current);
    };
    const sideways = (): void => {
      pin.scrollLeft = wrap.scrollLeft;
    };
    const resize = new win.ResizeObserver(() => {
      if (!rows.isConnected) stop();
      else fit();
    });
    const onScroll = (): void => {
      if (!rows.isConnected) stop();
      else day();
    };
    function stop(): void {
      resize.disconnect();
      view?.removeEventListener("scroll", onScroll);
    }
    resize.observe(rows);
    if (bar) resize.observe(bar);
    view.addEventListener("scroll", onScroll, { passive: true });
    wrap.addEventListener("scroll", sideways, { passive: true });
    fit();
    day();
  });
}

const NONE: Omit = new Set();

/** The commodity of a row's spending, when it is in one: its members' figures leave it out. */
const omitted = (spending: readonly Amount[]): Omit =>
  new Set(spending.length === 1 ? spending.map((a) => a.commodity) : []);

/**
 * The first cell of a row, which stays on the left: what it holds goes in a box that bounds its
 * width, as a table cell's own maximum width is not kept.
 */
const cell = (tr: HTMLElement): HTMLElement =>
  createDiv(createEl(tr, "td", { cls: "hueke-group-what" }), { cls: "hueke-group-box" });

/**
 * Amounts as figures, one line each, not flipped: a position is no income or expense. With
 * `signed`, each in the heatmap's color of its sign, one above zero with a plus sign, as a
 * transaction card's figures are. The
 * code, unless omitted, is small after the value; a commodity with a format is written through
 * it. A fraction has its fraction part small.
 */
function figures(
  c: PageContext,
  el: HTMLElement,
  list: readonly Amount[],
  omit: Omit,
  signed: boolean,
): void {
  const blind = c.host.settings().colorBlind;
  const commodities = commodityIndex(c.ledger);
  for (const a of list) {
    // As a transaction card colors its figures, not flipped: no account.
    const tone = amountTone(c, a, undefined, signed);
    const div = createDiv(el, { cls: `hueke-amount${toneClasses(tone, blind)}` });
    const omitted = omit.has(a.commodity);
    if (!omitted && commodities.get(a.commodity)?.format !== undefined) {
      div.textContent = tonedText(tone, c.show.amount(a));
      continue;
    }
    amountInto(div, tonedText(tone, c.show.value(a)));
    if (!omitted) createSpan(div, { cls: "hueke-group-unit", text: a.commodity });
  }
}
