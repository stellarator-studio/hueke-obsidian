// The calendar tab: a month of transactions on the txn-effective axis, in whole weeks, or only the
// chosen day's week; above it what is waiting, in one line (todo.ts); and the chosen day's
// transactions below: those with a time of day on a timeline, and above it, in one "All day" part,
// what has none: the transactions over several days and the events covering the day, those written
// with a date only, and the day's Balance assertions. A day with a Balance assertion has a dot in
// its top corner, on a phone in its bottom corner, as the bars run along the top there. A
// statement's closing and due dates are lines of their own before the transactions, and lead to the
// statement from the chosen day's list. The month is the pinned title, with ‹ › beside it and a
// month picker under it; with one week shown, ‹ › move by a week. A click on a day chooses it,
// moving to its month when it is a day before or after; a card opens the transaction. Planned
// transactions are there too, faint, and so are the periods of schedules and installment plans
// nothing is written for yet. On a phone the descriptions give way to a dot whose size tells
// how busy the day is compared with the rest of the ledger. The calendar is precise to the day: a
// transaction over several days, such as a month's rent, and an event, a transaction with no
// postings, are bars across their days, like a calendar's all-day events.

import type { Hueke } from "@hueke/hueke";
import { t } from "../../i18n";
import {
  addDays,
  dailyCounts,
  monthGrid,
  monthOf,
  percentileRank,
  rankSize,
  shiftMonth,
  barsBetween,
  datesWithTransactions,
  transactionsBetween,
  type Bar,
  weekdays,
  todayIn,
} from "../../ledger/calendar";
import { assertions } from "../../ledger/assertions";
import type { HeaderSlots, Order, PageContext, PageTab, TabOrder } from "./context";
import { orderCell, orderFrom } from "./timeline-state";
import { assertionCard, occurrenceClass, transactionCard, transactionTitle } from "./feed";
import { timeline } from "./timeline";
import { isEvent } from "../../ledger/events";
import { accountName } from "../../ledger/navigation";
import { timeOf } from "../../ledger/timeline";
import { unwrittenPeriods, type UnwrittenPeriod } from "../../ledger/period-list";
import { statementMarks, type StatementMark } from "../../ledger/statements";
import { activatable, clear, createDiv, createEl, createSpan } from "../dom";
import { statementLink } from "../host";
import { statementName } from "./reconcile/account";
import { icon } from "../icons";
import { iconButton } from "./controls";
import { monthChooser } from "./pickers/date";
import { floating } from "./pickers/floating";
import { savedObject, savedText } from "../../ledger/saved";
import { recordButton, ruleName } from "./rule";
import { TodoList } from "./todo";

/**
 * The lines a day's cell has room for under its number: lanes of bars, then transactions, then
 * "+N" for those left out.
 */
const LINES = 4;
/** The most lanes of bars a week draws; the bars beyond them are counted with the day's "+N". */
const LANES = 3;

/** How many days an arrow key moves on in the grid. */
const DAY_KEYS: Readonly<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

interface CalendarState {
  readonly month: string; // "2026-11"
  readonly day: string; // "2026-11-03"
  /** The chosen day's transactions: earliest first by default. */
  readonly order: Order;
  /** Whether only the chosen day's week is shown. */
  readonly week: boolean;
}

export class CalendarTab implements PageTab<CalendarState> {
  /** The month and the day chosen; "" until first drawn, for the ledger's today. */
  #month = "";
  #day = "";
  /** Set by choosing a day in the grid: the next drawing gives the focus back to it. */
  #focusDay = false;
  /** Whether the grid is folded to the chosen day's week; the month is then that day's. */
  #week = false;
  readonly #todo = new TodoList();
  readonly order: TabOrder = orderCell("asc");
  /** Whether the month picker under the title is open. */
  #picking = false;
  /** Set by opening the picker from the title: the next drawing focuses it, and only that one. */
  #focusPicker = false;
  /** The year the picker shows. */
  #pickerYear = 0;

  parse(state: unknown): CalendarState {
    const s = savedObject(state);
    return {
      month: savedText(s, "month", "", /^\d{4}-\d{2}$/),
      day: savedText(s, "day", "", /^\d{4}-\d{2}-\d{2}$/),
      order: orderFrom(s.order, "asc"),
      week: s.week === true,
    };
  }

  save(): CalendarState {
    return { month: this.#month, day: this.#day, order: this.order.get(), week: this.#week };
  }

  /** A new transaction is on the day chosen. */
  newTransaction(): { readonly day?: string } {
    return this.#day === "" ? {} : { day: this.#day };
  }

  restore(state: CalendarState): void {
    this.#picking = false;
    this.#week = state.week;
    this.#day = state.day;
    this.#month = state.week ? monthOf(state.day) : state.month;
    this.order.set(state.order);
  }

  /** Moves a month back or on, or, with one week shown, the chosen day a week. */
  #move(by: 1 | -1): void {
    if (this.#week) this.#choose(addDays(this.#day, 7 * by));
    else this.#month = shiftMonth(this.#month, by);
  }

  /** Starts on the ledger's today, where nothing else was chosen. */
  #start(ledger: Hueke): void {
    if (this.#day === "") this.#day = todayIn(ledger);
    if (this.#month === "") this.#month = monthOf(this.#day);
  }

  /** Chooses a day, and shows its month. */
  #choose(day: string): void {
    this.#day = day;
    this.#month = monthOf(day);
  }

  /** The month as the pinned title, ‹ › beside it; the title opens a month picker. */
  header(c: PageContext, slots: HeaderSlots): void {
    this.#start(c.ledger);
    const button = (el: HTMLElement, name: string, label: string, go: () => void): void => {
      iconButton(el, name, label, () => {
        go();
        c.redraw();
      });
    };
    const previous = t(this.#week ? "calendar.previousWeek" : "calendar.previous");
    button(slots.left, "chevron-left", previous, () => {
      this.#move(-1);
    });
    const [year = "", month = ""] = this.#month.split("-");
    clear(slots.title);
    slots.title.classList.add("hueke-popover-anchor");
    const name = t("calendar.month", { year, month: String(Number(month)) });
    const title = createEl(slots.title, "button", {
      cls: "hueke-menu-button",
      text: name,
      attr: {
        "aria-label": `${name}, ${t("calendar.pick")}`,
        "aria-expanded": String(this.#picking),
      },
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
        this.#choose(todayIn(c.ledger));
        this.#picking = false;
        c.redraw();
      },
      "hueke-today-button",
    );
    const current = todayIn(c.ledger);
    if (this.#day === current && this.#month === monthOf(current)) {
      now.classList.add("is-hidden");
      now.disabled = true;
      now.setAttribute("aria-hidden", "true");
    }
    button(
      slots.right,
      "chevron-right",
      t(this.#week ? "calendar.nextWeek" : "calendar.next"),
      () => {
        this.#move(1);
      },
    );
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
        // One week is of the chosen day, which is then the month's first.
        if (this.#week) this.#day = `${month}-01`;
        this.#month = month;
        this.#picking = false;
        c.redraw();
      },
    });
    this.#focusPicker = false;
  }

  render(c: PageContext, el: HTMLElement): void {
    const { ledger } = c;
    this.#start(ledger);
    // The ledger's own first day of the week, as Core numbers its weeks.
    const { weekStart } = c.ledger.settings;
    const weeks = monthGrid(this.#month, weekStart).filter(
      (week) => !this.#week || week.includes(this.#day),
    );
    const first = weeks[0]?.[0] ?? `${this.#month}-01`;
    const last = weeks.at(-1)?.at(-1) ?? `${this.#month}-28`;
    const days = transactionsBetween(ledger, first, last);
    this.#todo.render(c, el);
    const grid = createEl(el, "table", { cls: "hueke-calendar", attr: { role: "grid" } });
    const head = createEl(createEl(grid, "thead"), "tr");
    for (const w of weekdays(weekStart)) createEl(head, "th", { text: t(`weekday.${w}`) });
    const asserted = new Set(
      ledger.balances.map((b) => b.effective.localDate).filter((d) => d >= first && d <= last),
    );
    const rank = percentileRank(dailyCounts(ledger).values(), (a, b) => a - b);
    const now = todayIn(ledger);
    const marks = statementMarks(ledger, first, last, now);
    const periods = unwrittenPeriods(ledger, first, last, now);
    const body = createEl(grid, "tbody");
    // One day takes the Tab key: the chosen one, or the month's first; the arrow keys move on.
    const all = weeks.flat();
    const entry = all.includes(this.#day) ? this.#day : `${this.#month}-01`;
    const cells: HTMLElement[] = [];
    for (const week of weeks) {
      const row = createEl(body, "tr");
      const [weekFirst = first] = week;
      const weekLast = week.at(-1) ?? last;
      // Lanes are laid out a week at a time; each day draws all the week's lanes, so a bar stays
      // on one row across it.
      const weekBars = barsBetween(ledger, weekFirst, weekLast);
      const lanes = Math.min(LANES, Math.max(0, ...weekBars.map((b) => b.lane + 1)));
      for (const day of week) {
        const cell = createEl(row, "td", {
          attr: { role: "gridcell", "aria-selected": String(day === this.#day) },
        });
        cells.push(cell);
        // A day of the month before or after: shown dimmed, and choosing it moves to its month.
        if (monthOf(day) !== this.#month) cell.classList.add("hueke-outside");
        if (day === now) {
          cell.classList.add("hueke-today");
          cell.setAttribute("aria-current", "date");
        }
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
        const dayMarks = marks.get(day) ?? [];
        const due = periods.filter((p) => p.date === day);
        // The statements' dates, the transactions, then the periods to come, in the lines the lanes
        // leave, keeping one for "+N" when not all fit.
        const room = LINES - lanes;
        const entries = dayMarks.length + list.length + due.length;
        const fits = entries + (hiddenBars > 0 ? 1 : 0) <= room;
        const fitting = fits ? entries : Math.max(0, room - 1);
        const shownMarks = dayMarks.slice(0, fitting);
        for (const m of shownMarks)
          createDiv(cell, {
            cls: `hueke-entry hueke-statement-mark${m.overdue ? " is-overdue" : ""}`,
            text: markText(c.ledger, m),
          });
        const shown = fitting - shownMarks.length;
        for (const tx of list.slice(0, shown))
          createDiv(cell, {
            cls: `hueke-entry ${occurrenceClass(tx)}`,
            text: transactionTitle(ledger, tx) || "—",
          });
        for (const p of due.slice(0, Math.max(0, shown - list.length)))
          createDiv(cell, {
            cls: `hueke-entry ${p.overdue ? "hueke-error" : "hueke-planned"}`,
            text: ruleName(p.rule),
          });
        // On a narrow screen the descriptions give way to a dot sized by the day's percentile rank;
        // a day with nothing but periods to come has a small dashed one.
        if (list.length > 0) {
          const count = t("transactions.count", { count: list.length });
          createDiv(cell, {
            cls: `hueke-dot hueke-dot-${String(rankSize(rank(list.length)))}`,
            attr: { title: count, "aria-label": count },
          });
        } else if (due.length > 0) {
          const names = due.map((p) => ruleName(p.rule)).join(", ");
          createDiv(cell, {
            cls: "hueke-dot hueke-dot-1 is-to-come",
            attr: { title: names, "aria-label": names },
          });
        }
        const hidden = entries - fitting + hiddenBars;
        if (hidden > 0) createDiv(cell, { cls: "hueke-more", text: `+${String(hidden)}` });
        activatable(
          cell,
          () => {
            this.#choose(day);
            this.#focusDay = true;
            c.redraw();
          },
          "button",
        );
        cell.setAttribute("tabindex", day === entry ? "0" : "-1");
        cell.addEventListener("keydown", (e) => {
          const by = DAY_KEYS[e.key];
          const to = by === undefined ? undefined : cells[all.indexOf(day) + by];
          if (!to || e.target !== cell) return;
          e.preventDefault();
          cell.setAttribute("tabindex", "-1");
          to.setAttribute("tabindex", "0");
          to.focus();
        });
      }
    }
    if (this.#focusDay) cells[all.indexOf(this.#day)]?.focus({ preventScroll: true });
    this.#focusDay = false;
    iconButton(
      createDiv(el, { cls: "hueke-calendar-fold" }),
      this.#week ? "chevron-down" : "chevron-up",
      t(this.#week ? "calendar.unfold" : "calendar.fold"),
      () => {
        this.#week = !this.#week;
        // The week is of the chosen day, whichever month was being looked at.
        this.#month = monthOf(this.#day);
        c.redraw();
      },
    ).setAttribute("aria-expanded", String(!this.#week));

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
    const dayMarks =
      day >= first && day <= last
        ? (marks.get(day) ?? [])
        : (statementMarks(ledger, day, day, now).get(day) ?? []);
    const due =
      day >= first && day <= last
        ? periods.filter((p) => p.date === day)
        : unwrittenPeriods(ledger, day, day, now);
    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", { text: t("calendar.day", { day }) });
    const desc = this.order.get() === "desc";
    const inOrder = <T>(xs: readonly T[]): readonly T[] => (desc ? [...xs].reverse() : xs);
    const timed = list.filter((tx) => timeOf(tx.effective.literal) !== undefined);
    const dated = list.filter((tx) => timeOf(tx.effective.literal) === undefined);
    const untimed =
      dayMarks.length + allDay.length + dated.length + due.length + dayAssertions.length;
    if (untimed + timed.length === 0) {
      createDiv(section, { cls: "hueke-empty", text: t("calendar.noTransactions") });
      return;
    }
    // What has no time of day is not on the timeline but in one "All day" part above it: the
    // statements closing or due that day, the transactions over several days and the events that
    // cover the day, those written with a date only, the periods nothing is written for, then the
    // Balances, which hold at the end of the day; all of it reversed with the order.
    if (untimed > 0) {
      createEl(section, "h5", { text: t("calendar.allDay") });
      const box = createDiv(section, { cls: "hueke-all-day" });
      const cards: (() => void)[] = [
        ...dayMarks.map((m) => () => {
          statementEntry(c, box, m);
        }),
        ...allDay.map((tx) => () => {
          transactionCard(c, box, tx);
        }),
        ...dated.map((tx) => () => {
          transactionCard(c, box, tx);
        }),
        ...due.map((p) => () => {
          periodCard(c, box, p);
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

/** A statement's closing or due date as a day's cell shows it: what it is and the account. */
function markText(ledger: Hueke, m: StatementMark): string {
  const account = accountName(ledger, m.account.id);
  return t(m.kind === "closes" ? "calendar.closes" : "calendar.due", { account });
}

/**
 * A statement's closing or due date in the chosen day's list: what it is, the account and the
 * statement; it opens the statement in the reconcile tab.
 */
function statementEntry(c: PageContext, el: HTMLElement, m: StatementMark): void {
  const line = createDiv(el, {
    cls: `hueke-statement-entry hueke-link${m.overdue ? " is-overdue" : ""}`,
  });
  createSpan(line, { cls: "hueke-statement-entry-kind", text: markText(c.ledger, m) });
  createSpan(line, { cls: "hueke-statement-entry-name", text: statementName(m.label) });
  if (m.overdue)
    createSpan(line, {
      cls: "hueke-chip hueke-statement-state is-overdue",
      text: t("statement.overdue"),
    });
  activatable(line, () => {
    // Core lists a statement only once the one before has closed, so one that has not closed yet
    // is opened as of its closing date, from its due date too.
    const future = m.closes > todayIn(c.ledger);
    c.open(statementLink(m.account.id, m.label, ...(future ? [m.closes] : [])));
  });
}

/**
 * A period nothing is written for in the chosen day's list, as a transaction's card; it opens its
 * rule in the planning tab. Unless it posts itself, the button that records it is under the card,
 * so that the amounts of all cards line up.
 */
function periodCard(c: PageContext, el: HTMLElement, p: UnwrittenPeriod): void {
  const item = transactionCard(c, el, p.transaction, undefined, undefined, {
    ...p,
    onOpen: () => {
      c.open({ tab: "planning", rule: p.rule.record.id });
    },
  });
  if (!p.posts) recordButton(c, createDiv(item, { cls: "hueke-card-action" }), p.transaction);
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
