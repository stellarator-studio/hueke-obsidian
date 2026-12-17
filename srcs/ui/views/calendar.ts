// The calendar tab: a month of transactions on the txn-effective axis, in whole weeks, and the
// chosen day's transactions below: those with a time of day on a timeline, and above it, in one
// "All day" part, what has none: the transactions over several days and the events covering the
// day, those written with a date only, and the day's Balance assertions. A day with a Balance
// assertion has a dot in its top corner, on a phone in its bottom corner, as the bars run along
// the top there. The month is the pinned title, with ‹ › beside it and a month picker under it. A
// click on a day chooses it, moving to its month when it is a day before or after; a card opens
// the transaction. On a phone the descriptions give way to a dot whose size tells how busy the day
// is compared with the rest of the ledger. The calendar is precise to the day: a transaction over
// several days, such as a month's rent, and an event, a transaction with no postings, are bars
// across their days, like a calendar's all-day events.

import { t } from "../../i18n";
import {
  dailyCounts,
  monthGrid,
  today,
  monthOf,
  percentileRank,
  rankSize,
  shiftMonth,
  barsBetween,
  datesWithTransactions,
  transactionsBetween,
  type Bar,
  weekdays,
} from "../../ledger/calendar";
import { assertions } from "../../ledger/assertions";
import {
  orderFrom,
  type HeaderSlots,
  type Order,
  type PageContext,
  type PageTab,
  type TabOrder,
} from "./page";
import { assertionCard, occurrenceClass, transactionCard, transactionTitle } from "./feed";
import { timeline } from "./timeline";
import { isEvent } from "../../ledger/events";
import { timeOf } from "../../ledger/timeline";
import { clear, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { iconButton } from "./controls";
import { monthChooser } from "./pickers/date";
import { floating } from "./pickers/floating";
import { savedObject, savedText } from "../../ledger/saved";

/**
 * The lines a day's cell has room for under its number: lanes of bars, then transactions, then
 * "+N" for those left out.
 */
const LINES = 4;
/** The most lanes of bars a week draws; the bars beyond them are counted with the day's "+N". */
const LANES = 3;

interface CalendarState {
  readonly month: string; // "2026-11"
  readonly day: string; // "2026-11-03"
  /** The chosen day's transactions: earliest first by default. */
  readonly order: Order;
}

export class CalendarTab implements PageTab<CalendarState> {
  #month = monthOf(today());
  #day = today();
  #order: Order = "asc";

  readonly order: TabOrder = {
    get: () => this.#order,
    set: (order) => {
      this.#order = order;
    },
  };
  /** Whether the month picker under the title is open. */
  #picking = false;
  /** Set by opening the picker from the title: the next drawing focuses it, and only that one. */
  #focusPicker = false;
  /** The year the picker shows. */
  #pickerYear = Number(today().slice(0, 4));

  parse(state: unknown): CalendarState {
    const s = savedObject(state);
    return {
      month: savedText(s, "month", monthOf(today()), /^\d{4}-\d{2}$/),
      day: savedText(s, "day", today(), /^\d{4}-\d{2}-\d{2}$/),
      order: orderFrom(s.order, "asc"),
    };
  }

  save(): CalendarState {
    return { month: this.#month, day: this.#day, order: this.#order };
  }

  restore(state: CalendarState): void {
    this.#picking = false;
    this.#month = state.month;
    this.#day = state.day;
    this.#order = state.order;
  }

  /** The month as the pinned title, ‹ › beside it; the title opens a month picker. */
  header(c: PageContext, slots: HeaderSlots): void {
    const button = (el: HTMLElement, name: string, label: string, go: () => void): void => {
      iconButton(el, name, label, () => {
        go();
        c.redraw();
      });
    };
    button(slots.left, "chevron-left", t("calendar.previous"), () => {
      this.#month = shiftMonth(this.#month, -1);
    });
    const [year = "", month = ""] = this.#month.split("-");
    clear(slots.title);
    slots.title.classList.add("hueke-popover-anchor");
    const title = createEl(slots.title, "button", {
      cls: "hueke-menu-button",
      text: t("calendar.month", { year, month: String(Number(month)) }),
      attr: { "aria-label": t("calendar.pick"), "aria-expanded": String(this.#picking) },
    });
    icon(
      createSpan(title, { cls: "hueke-menu-chevron" }),
      this.#picking ? "chevron-up" : "chevron-down",
    );
    title.addEventListener("click", () => {
      this.#picking = !this.#picking;
      this.#focusPicker = this.#picking;
      this.#pickerYear = Number(year);
      c.redraw();
    });
    // Today, as an icon like ‹ ›, between the title and ›; hidden while today's month is shown
    // with today chosen, keeping its room so › stays where it is.
    const now = iconButton(
      slots.right,
      "calendar-check",
      t("date.today"),
      () => {
        this.#month = monthOf(today());
        this.#day = today();
        this.#picking = false;
        c.redraw();
      },
      "hueke-today-button",
    );
    if (this.#day === today() && this.#month === monthOf(today())) {
      now.classList.add("is-hidden");
      now.disabled = true;
      now.setAttribute("aria-hidden", "true");
    }
    button(slots.right, "chevron-right", t("calendar.next"), () => {
      this.#month = shiftMonth(this.#month, 1);
    });
    if (this.#picking) this.#picker(c, slots.title, title);
  }

  /**
   * A year with ‹ ›, and its twelve months to choose from, floating under the title. Escape or a
   * press outside closes it. Moving between years draws the picker alone, keeping the focus; it
   * takes the focus when opened from the title.
   */
  #picker(c: PageContext, anchor: HTMLElement, title: HTMLElement): void {
    const picker = floating(anchor, "hueke-month-picker", (by) => {
      this.#picking = false;
      title.setAttribute("aria-expanded", "false");
      if (by === "escape") title.focus();
    });
    monthChooser(picker, {
      year: this.#pickerYear,
      current: this.#month,
      focus: this.#focusPicker,
      marked: datesWithTransactions(c.ledger),
      onYear: (year) => {
        this.#pickerYear = year;
      },
      onChoose: (month) => {
        this.#month = month;
        this.#picking = false;
        c.redraw();
      },
    });
    this.#focusPicker = false;
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    // The ledger's own first day of the week, as Core numbers its weeks.
    const { weekStart } = c.ledger.settings;
    const weeks = monthGrid(this.#month, weekStart);
    const first = weeks[0]?.[0] ?? `${this.#month}-01`;
    const last = weeks.at(-1)?.at(-1) ?? `${this.#month}-28`;
    const days = transactionsBetween(ledger, first, last);
    const grid = createEl(el, "table", { cls: "hueke-calendar" });
    const head = createEl(createEl(grid, "thead"), "tr");
    for (const w of weekdays(weekStart)) createEl(head, "th", { text: t(`weekday.${w}`) });
    const asserted = new Set(
      ledger.balances.map((b) => b.effective.localDate).filter((d) => d >= first && d <= last),
    );
    const rank = percentileRank(dailyCounts(ledger).values(), (a, b) => a - b);
    const body = createEl(grid, "tbody");
    const now = today();
    for (const week of weeks) {
      const row = createEl(body, "tr");
      const [weekFirst = first] = week;
      const weekLast = week.at(-1) ?? last;
      // Lanes are laid out a week at a time; each day draws all the week's lanes, so a bar stays
      // on one row across it.
      const weekBars = barsBetween(ledger, weekFirst, weekLast);
      const lanes = Math.min(LANES, Math.max(0, ...weekBars.map((b) => b.lane + 1)));
      for (const day of week) {
        const cell = createEl(row, "td");
        // A day of the month before or after: shown dimmed, and choosing it moves to its month.
        if (monthOf(day) !== this.#month) cell.classList.add("hueke-outside");
        if (day === now) cell.classList.add("hueke-today");
        if (day === this.#day) cell.classList.add("hueke-selected");
        createDiv(cell, { cls: "hueke-day", text: String(Number(day.slice(8))) });
        const covering = weekBars.filter((b) => b.first <= day && b.last >= day);
        if (lanes > 0)
          barLanes(cell, day, covering, lanes, day === weekFirst, (tx) =>
            transactionTitle(ledger, tx),
          );
        const hiddenBars = covering.filter((b) => b.lane >= LANES).length;
        // A day with a Balance assertion has a dot in its corner.
        if (asserted.has(day))
          createDiv(cell, {
            cls: "hueke-balance-dot",
            attr: { title: t("assertion.hard"), "aria-label": t("assertion.hard") },
          });
        const list = days.get(day) ?? [];
        // The transactions in the lines the lanes leave, keeping one for "+N" when not all fit.
        const room = LINES - lanes;
        const fits = list.length + (hiddenBars > 0 ? 1 : 0) <= room;
        const shown = fits ? list.length : Math.max(0, room - 1);
        for (const tx of list.slice(0, shown))
          createDiv(cell, {
            cls: `hueke-entry ${occurrenceClass(tx)}`,
            text: transactionTitle(ledger, tx) || "—",
          });
        // On a narrow screen the descriptions give way to a dot sized by the day's percentile rank.
        if (list.length > 0) {
          const count = t("transactions.count", { count: list.length });
          createDiv(cell, {
            cls: `hueke-dot hueke-dot-${String(rankSize(rank(list.length)))}`,
            attr: { title: count, "aria-label": count },
          });
        }
        const hidden = list.length - shown + hiddenBars;
        if (hidden > 0) createDiv(cell, { cls: "hueke-more", text: `+${String(hidden)}` });
        cell.addEventListener("click", () => {
          this.#day = day;
          this.#month = monthOf(day);
          c.redraw();
        });
      }
    }

    // The chosen day's transactions; a day outside the month shown is looked up in its own month.
    // A pad's generated transaction is shown on its Balance's card.
    const day = this.#day;
    const dayAssertions = assertions(ledger, c.diagnostics, (b) => b.effective.localDate === day);
    const padded = new Set(dayAssertions.flatMap((a) => (a.padding ? [a.padding] : [])));
    const list = (
      day >= first && day <= last
        ? (days.get(day) ?? [])
        : (transactionsBetween(ledger, day, day).get(day) ?? [])
    ).filter((tx) => !padded.has(tx));
    // The bars that cover the day: transactions over several days and events.
    const allDay = barsBetween(ledger, day, day).map((b) => b.transaction);
    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", { text: t("calendar.day", { day }) });
    const desc = this.#order === "desc";
    const inOrder = <T>(xs: readonly T[]): readonly T[] => (desc ? [...xs].reverse() : xs);
    const timed = list.filter((tx) => timeOf(tx.effective.literal) !== undefined);
    const dated = list.filter((tx) => timeOf(tx.effective.literal) === undefined);
    if (allDay.length + list.length + dayAssertions.length === 0) {
      createDiv(section, { cls: "hueke-empty", text: t("calendar.noTransactions") });
      return;
    }
    // What has no time of day is not on the timeline but in one "All day" part above it: the
    // transactions over several days and the events that cover the day, those written with a date
    // only, then the Balances, which hold at the end of the day; all of it reversed with the order.
    if (allDay.length + dated.length + dayAssertions.length > 0) {
      createEl(section, "h5", { text: t("calendar.allDay") });
      const box = createDiv(section, { cls: "hueke-all-day" });
      const cards: (() => void)[] = [
        ...allDay.map((tx) => () => {
          transactionCard(c, box, tx);
        }),
        ...dated.map((tx) => () => {
          transactionCard(c, box, tx);
        }),
        ...dayAssertions.map((a) => () => {
          assertionCard(c, box, a);
        }),
      ];
      for (const draw of inOrder(cards)) draw();
      if (timed.length > 0) createEl(section, "h5", { text: t("calendar.timed") });
    }
    if (timed.length > 0) {
      const line = timeline(section);
      for (const tx of inOrder(timed)) transactionCard(c, line, tx);
    }
  }
}

/**
 * The lanes of bars in a day's cell: in each lane, the part of the bar that covers the day, or an
 * empty part to keep the lanes in line. A bar's title is written where it starts and on the first
 * day of each week (`weekStart`); its ends are rounded.
 */
function barLanes(
  cell: HTMLElement,
  day: string,
  covering: readonly Bar[],
  lanes: number,
  weekStart: boolean,
  title: (tx: Bar["transaction"]) => string,
): void {
  const box = createDiv(cell, { cls: "hueke-bars" });
  for (let lane = 0; lane < lanes; lane++) {
    const bar = covering.find((b) => b.lane === lane);
    if (!bar) {
      createDiv(box, { cls: "hueke-bar is-empty" });
      continue;
    }
    const tx = bar.transaction;
    const starts = bar.first === day;
    const name = title(tx) || "—";
    const part = createDiv(box, {
      cls: [
        "hueke-bar",
        isEvent(tx) ? "is-event" : "",
        starts ? "is-start" : "",
        bar.last === day ? "is-end" : "",
        occurrenceClass(tx),
      ]
        .filter((x) => x !== "")
        .join(" "),
      attr: { title: name },
    });
    if (starts || weekStart) part.textContent = name;
  }
}
