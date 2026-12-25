// A vertical timeline: day markers on a line, with cards for the transactions, postings or Balance
// assertions of each day. A card's top line holds its state when planned or cancelled, or for a
// record such as a Balance its kind as a chip, its time of day, the entities it names and, for a
// posting, the running balance, and is not there with none of them; then its description and
// amount, a posting's cost and price as written, the start of its comments and chips such as
// breakdown names, its postings' lines and its tags. A card opens the transaction's details; an
// entity opens the entity. A long timeline is drawn a few days at a time, the next ones as its end
// comes into view.

import { t } from "../../i18n";
import type { Posting } from "@hueke/hueke";
import { weekdayOf } from "../../ledger/calendar";
import type { Presenter } from "../../ledger/display";
import { priceText, rateText } from "../../ledger/notes";
import type { StatusKind } from "../../ledger/status";
import { drawInSteps, type Steps } from "./steps";
import { activatable, createDiv, createSpan } from "../dom";
import { statusIcon } from "./status";
import { amountInto, entityChip, zoneChip, type ChipEntity } from "./controls";

export function timeline(el: HTMLElement): HTMLElement {
  return createDiv(el, { cls: "hueke-timeline" });
}

/** How many days a timeline draws at a time. */
const DAYS_PER_STEP = 30;
/**
 * The room left above a day scrolled to, under the pinned header, in pixels: past the fade under
 * the header on phones.
 */
const MARGIN = 32;

export type LazyDays = Steps;

/**
 * Draws days onto a timeline a step at a time (`drawInSteps`); returns what draws every day up to
 * the one at an index.
 */
export function lazyDays<T>(
  line: HTMLElement,
  days: readonly T[],
  draw: (day: T) => void,
  o: LazyDays,
): (index: number) => void {
  return drawInSteps(line, days, draw, {
    ...o,
    step: DAYS_PER_STEP,
    more: (left) => t("timeline.more", { days: left }),
  });
}

/** A local date; a time written as a period, such as a month, is not one. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The marker of one day, with its weekday and a faint note, such as that the day is before an
 * event; `dayOnTimeline` finds it by its date. With `open`, the date opens the day there, such as
 * on the calendar; a date that is not a day, such as a month, does not.
 */
export function dayMarker(
  el: HTMLElement,
  date: string,
  note?: string,
  open?: (day: string) => void,
): void {
  const marker = createDiv(el, { cls: "hueke-timeline-day", attr: { "data-date": date } });
  // A day, not a period such as a month, opens with `open`, such as on the calendar.
  const day = createSpan(marker, { cls: "hueke-timeline-date", text: date });
  if (open !== undefined && DAY.test(date)) {
    day.classList.add("hueke-link");
    activatable(day, () => {
      open(date);
    });
  }
  createSpan(marker, { cls: "hueke-timeline-weekday", text: t(`weekday.${weekdayOf(date)}`) });
  if (note !== undefined) createSpan(marker, { cls: "hueke-timeline-note", text: note });
}

/**
 * Scrolls the view the timeline `line` is in to the marker of the day `date`, below the view's
 * pinned header; nothing when that day is not drawn.
 */
export function dayOnTimeline(line: HTMLElement, date: string): void {
  const marker = [...line.querySelectorAll<HTMLElement>(".hueke-timeline-day")].find(
    (m) => m.dataset.date === date,
  );
  if (marker) scrollToItem(marker);
}

/**
 * Once the view is laid out, scrolls the view `line` is in to the card's item that `selector`
 * finds there and marks it for a moment, as the record a link pointed at. The item is looked up
 * then, as the view may have been drawn again since; nothing when it is not there, such as when
 * the conditions leave it out. Either way `done` is called then, so it is tried once.
 */
export function cardOnTimeline(line: HTMLElement, selector: string, done: () => void): void {
  const view = line.closest<HTMLElement>(".hueke-view");
  const win = line.ownerDocument.defaultView;
  const run = (): void => {
    done();
    const item = view?.querySelector<HTMLElement>(selector);
    if (!item) return;
    scrollToItem(item);
    item.classList.add("is-pointed");
    win?.setTimeout(() => {
      item.classList.remove("is-pointed");
    }, POINTED_MS);
  };
  if (win) win.requestAnimationFrame(run);
  else run();
}

/** How long a card a link pointed at stays marked, in milliseconds. */
const POINTED_MS = 2000;

/** Scrolls the view `el` is in to it, below the view's pinned header. */
function scrollToItem(el: HTMLElement): void {
  const view = el.closest<HTMLElement>(".hueke-view");
  if (!view) return;
  const pinned = view.querySelector<HTMLElement>(".hueke-sticky")?.offsetHeight ?? 0;
  const top =
    el.getBoundingClientRect().top -
    view.getBoundingClientRect().top +
    view.scrollTop -
    pinned -
    MARGIN;
  view.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

/**
 * A figure as text, marked negative for its color. Amounts in several commodities are on lines of
 * their own, joined by line breaks.
 */
export interface Figure {
  readonly text: string;
  readonly negative: boolean;
  /** The exact amount when `text` is rounded, shown on hover (`Presenter.exact`). */
  readonly exact?: string;
  /**
   * Whether money came in or went out, in the heatmap's colors, in place of `negative`'s:
   * "positive" or "negative", or "neutral" for a figure with no sign; blue and orange with
   * `colorBlind`.
   */
  readonly tone?: "positive" | "negative" | "neutral";
  readonly colorBlind?: boolean;
  /** Small text over the figure, such as what was given in an exchange. */
  readonly lead?: string;
  /** Worked out rather than written, such as quantity × unit price; shown faint, with why. */
  readonly derived?: boolean;
  /**
   * Amounts in several commodities, one line each, each colored by its own sign, in place of
   * `text`'s lines; the figure's own color is then not used.
   */
  readonly parts?: readonly FigurePart[];
}

/** One commodity's line of a figure, colored as a figure is. */
interface FigurePart {
  readonly text: string;
  readonly negative: boolean;
  readonly tone?: "positive" | "negative" | "neutral";
}

export interface CardLine {
  readonly text: string;
  /** A dot in the color of an account type, as in the account trees: "asset", "none", … */
  readonly marker?: string;
  /**
   * A second account, for a line that shows two postings: `text → pair`, from where the money
   * came to where it went. With `exchange`, each side's `figure`, if any, follows its account,
   * and on a narrow card the pair goes on a line of its own after `↓`.
   */
  readonly pair?: {
    readonly text: string;
    readonly marker?: string;
    readonly kind?: CardKind;
    readonly exchange?: true;
    /** With `exchange`, the amount it went in, when the headline does not show its commodity. */
    readonly figure?: Figure;
    readonly onOpen?: () => void;
  };
  /** A chip after the account, such as the group ledger on a shared account. */
  readonly kind?: CardKind;
  /** Where the money went, under where it came from: indented after `→`. */
  readonly to?: true;
  /**
   * On a posting's card, the other side: where its money went, `→`, or came from, `←`, with how
   * many more postings there are.
   */
  readonly other?: { readonly arrow: "→" | "←"; readonly more: number };
  /** A posting's cost and price as written: "@@ 67,340 NTD". */
  readonly price?: string;
  readonly status?: StatusKind;
  readonly figure?: Figure;
  /** Chips under the line, such as the names of a posting's breakdown. */
  readonly chips?: readonly string[];
  /** Entity references under the line, after the chips; each can open the entity. */
  readonly entities?: readonly CardEntity[];
  /** What the posting is linked to, after the account. */
  readonly link?: LinkMark;
  /** Opens the posting, such as on its account's timeline; its account name is then a link. */
  readonly onOpen?: () => void;
}

/**
 * The one mark of what a record is linked to, which opens its linked records: on an obligation,
 * whose name is never shown, whether it is settled; otherwise "Linked records", for a record that
 * tags of other scopes link, such as a refund and the transaction it refunds.
 */
export interface LinkMark {
  /** On an obligation, whether it is settled; left out for a record linked only by tags. */
  readonly settled?: boolean;
  /** Opens the linked records; left out where they are shown already. */
  readonly onOpen?: () => void;
}

/**
 * Draws a link mark; one with `onOpen` opens it, not what it is drawn in. After an account,
 * `inline` sets it apart from the account.
 */
export function linkMark(el: HTMLElement, m: LinkMark, inline = false): void {
  if (inline) el = createSpan(el, { cls: "hueke-obligation-mark" });
  const { settled } = m;
  const mark = createSpan(el, {
    cls:
      settled === undefined
        ? "hueke-chip hueke-link-mark"
        : `hueke-chip hueke-obligation-state${settled ? " is-settled" : ""}`,
    text:
      settled === undefined
        ? t("popup.linked")
        : t(settled ? "obligation.settled" : "obligation.open"),
  });
  const open = m.onOpen;
  if (!open) return;
  mark.classList.add("hueke-link");
  mark.setAttribute("title", t("popup.linked"));
  activatable(mark, open, "link", { inside: true });
}

export type CardEntity = ChipEntity;

/**
 * A chip after a card's state, naming what kind of record it is, such as a Balance assertion or a
 * period of a schedule: its keyword or name, in a color of its kind.
 */
export interface CardKind {
  readonly text: string; // "balance"
  /** The kind's class, for its color, such as "hueke-kind-balance". */
  readonly cls: string;
  /** A tooltip, such as whether the assertion holds. */
  readonly title?: string;
}

export interface Card {
  readonly status?: StatusKind;
  /** Drawn after the state. */
  readonly kind?: CardKind;
  /** What else to say of the state, after the kind, such as that a period is overdue. */
  readonly due?: { readonly text: string; readonly overdue: boolean };
  readonly time?: string; // time of day, "12:30"
  /** The time's zone, as a chip before the time, when it is not the ledger's. */
  readonly zone?: string;
  /** What the record is linked to, after the time and the entities. */
  readonly link?: LinkMark;
  /** The transaction's primary tag as a chip at the top right, `^travel`, when the card shows it. */
  readonly primaryTag?: string;
  readonly title: string;
  readonly cls?: string;
  readonly figure?: Figure;
  /** A transaction's headline amount: a rule under `figure`, as under a total. */
  readonly total?: true;
  readonly running?: Figure;
  /** A posting's cost and price as written, under its amount. */
  readonly price?: string;
  /**
   * Metadata values on one faint line under the title, such as those an account's `view_meta`
   * names, each as `name: value`; the whole line is the tooltip, with the keys as written.
   */
  readonly fields?: readonly {
    readonly key: string;
    readonly name: string;
    readonly value: string;
  }[];
  /** Comments, shown in part. */
  readonly note?: string;
  /** Entity references, shown after the time; each can open the entity. */
  readonly entities?: readonly CardEntity[];
  /** Accounts, as chips before the others, such as the sub-account a posting is on. */
  readonly accounts?: readonly CardEntity[];
  /** Short labels, such as the names of a posting's breakdown lines. */
  readonly chips?: readonly string[];
  /** Faint labels after the others, from elsewhere, with where they come from as a tooltip. */
  readonly borrowed?: readonly { readonly text: string; readonly title: string }[];
  readonly lines: readonly CardLine[];
  /** Plain tags, as chips on the last row; each can open the tag. */
  readonly tags?: readonly CardEntity[];
  /** Lines left out, after those drawn; said on a faint line of its own. */
  readonly more?: number;
  /** A faint last line, such as how many records an event gathers. */
  readonly footer?: string;
  /**
   * The account chip and the link mark open the same linked records, as on an obligation:
   * hovering either shows both hovered.
   */
  readonly joined?: true;
  readonly onOpen: () => void;
}

/**
 * A record's kind as a chip, in the color of its kind; `inline`, after an account, spaced as an
 * obligation's state (`linkMark`).
 */
export function kindChip(parent: HTMLElement, kind: CardKind, inline = false): HTMLElement {
  if (inline) parent = createSpan(parent, { cls: "hueke-obligation-mark" });
  return createSpan(parent, {
    cls: `hueke-chip hueke-kind hueke-framed ${kind.cls}`,
    text: kind.text,
    ...(kind.title !== undefined && { attr: { title: kind.title } }),
  });
}

/** Draws a card on the timeline `el`; returns its item, such as to scroll to it. */
export function card(el: HTMLElement, c: Card): HTMLElement {
  const item = createDiv(el, { cls: `hueke-timeline-item ${c.cls ?? ""}` });
  const box = createDiv(item, { cls: `hueke-card hueke-link${c.joined ? " is-joined" : ""}` });
  activatable(box, c.onOpen, "button");
  const meta = createDiv(box, { cls: "hueke-card-meta" });
  const when = createDiv(meta, { cls: "hueke-card-when" });
  if (c.status) statusIcon(when, c.status);
  if (c.kind) kindChip(when, c.kind);
  if (c.due) createSpan(when, { cls: c.due.overdue ? "hueke-error" : "", text: c.due.text });
  if (c.zone !== undefined) zoneChip(when, c.zone);
  if (c.time !== undefined) createSpan(when, { cls: "hueke-card-time", text: c.time });
  for (const e of c.entities ?? []) entityChip(when, e);
  if (c.link) linkMark(when, c.link);
  // A transaction has one primary tag at most: at the top right, before a running balance.
  if (c.primaryTag !== undefined || c.running) {
    const side = createSpan(meta, { cls: "hueke-card-side" });
    if (c.primaryTag !== undefined)
      createSpan(side, {
        cls: "hueke-chip hueke-primary-tag",
        text: c.primaryTag,
        attr: { title: t("transaction.primaryTag") },
      });
    if (c.running) figure(side, c.running, "hueke-card-running");
  } else if (when.childElementCount === 0) meta.remove();

  const head = createDiv(box, { cls: "hueke-card-head" });
  // With no title, "(no description)", faint.
  createDiv(head, {
    cls: c.title === "" ? "hueke-card-title is-untitled" : "hueke-card-title",
    text: c.title || t("transaction.untitled"),
  });
  // A transaction's headline amount has a rule under it, as a total does.
  if (c.figure) figure(head, c.figure, c.total ? "hueke-card-total" : "");
  if (c.fields !== undefined && c.fields.length > 0) {
    // A value written on several lines is one line here.
    const fields = c.fields.map((f) => ({ ...f, value: f.value.replace(/\s*\n\s*/g, " ") }));
    createDiv(box, {
      cls: "hueke-card-fields",
      text: fields.map((f) => `${f.name}: ${f.value}`).join(" · "),
      attr: { title: fields.map((f) => `${f.key}: ${f.value}`).join(" · ") },
    });
  }
  if (c.price !== undefined) createDiv(box, { cls: "hueke-card-price", text: c.price });
  if (c.note !== undefined && c.note !== "")
    createDiv(box, { cls: "hueke-card-note", text: c.note });
  const accounts = c.accounts ?? [];
  const chips = c.chips ?? [];
  const borrowed = c.borrowed ?? [];
  if (accounts.length + chips.length + borrowed.length > 0) {
    const row = createDiv(box, { cls: "hueke-card-chips" });
    for (const a of accounts) linkChip(row, a, "hueke-account-chip");
    for (const x of chips) createSpan(row, { cls: "hueke-card-item", text: x });
    for (const x of borrowed)
      createSpan(row, {
        cls: "hueke-card-item is-borrowed",
        text: x.text,
        attr: { title: x.title },
      });
  }
  // Under a headline amount, the lines' amounts are faint.
  const lineFigure = c.figure ? "hueke-card-line-amount" : "";
  for (const line of c.lines) {
    const row = createDiv(box, { cls: "hueke-card-line" });
    const label = createSpan(row, { cls: "hueke-card-account" });
    if (line.status) statusIcon(label, line.status);
    if (line.pair) {
      // Two accounts on one line, each cut short on its own, the arrow toward where it went.
      label.classList.add("is-pair");
      const name = (
        text: string,
        marker: string | undefined,
        onOpen: (() => void) | undefined,
        el = label,
        kind?: CardKind,
      ): void => {
        const part = createSpan(el, { cls: "hueke-card-account-part", attr: { title: text } });
        if (marker !== undefined)
          createSpan(part, { cls: `hueke-tree-marker hueke-type-${marker}` });
        accountName(part, text, onOpen);
        // After the account, as an obligation's state.
        if (kind) kindChip(part, kind, true);
      };
      if (line.pair.exchange) {
        // Two halves, each kept on one line: where it came from with the amount, then `→` and
        // where it went; on a narrow card the second half goes under the first, after `↓`.
        label.classList.add("is-exchange");
        const from = createSpan(label, { cls: "hueke-card-half" });
        name(line.text, line.marker, line.onOpen, from, line.kind);
        if (line.figure) figure(from, line.figure, lineFigure);
        const to = createSpan(label, { cls: "hueke-card-half" });
        const arrow = createSpan(to, { cls: "hueke-card-arrow" });
        createSpan(arrow, { cls: "hueke-arrow-across", text: "→" });
        createSpan(arrow, { cls: "hueke-arrow-down", text: "↓" });
        name(line.pair.text, line.pair.marker, line.pair.onOpen, to, line.pair.kind);
        if (line.pair.figure) figure(to, line.pair.figure, lineFigure);
      } else {
        name(line.text, line.marker, line.onOpen, label, line.kind);
        createSpan(label, { cls: "hueke-card-arrow", text: "→" });
        name(line.pair.text, line.pair.marker, line.pair.onOpen, label, line.pair.kind);
      }
    } else {
      label.setAttribute("title", line.text);
      if (line.to) {
        row.classList.add("is-to");
        createSpan(label, { cls: "hueke-card-arrow", text: "→" });
      }
      if (line.other) {
        row.classList.add("is-other");
        createSpan(label, { cls: "hueke-card-arrow", text: line.other.arrow });
      }
      if (line.marker !== undefined)
        createSpan(label, { cls: `hueke-tree-marker hueke-type-${line.marker}` });
      accountName(label, line.text, line.onOpen);
      if (line.kind) kindChip(label, line.kind, true);
      if (line.other && line.other.more > 0)
        createSpan(row, {
          cls: "hueke-card-others",
          text: t("card.morePostings", { count: line.other.more }),
        });
    }
    if (line.link) {
      linkMark(label, line.link, true);
      // On an obligation the account opens the same linked records: hovered together.
      if (line.link.onOpen && line.onOpen) label.classList.add("is-joined");
    }
    if (line.price !== undefined)
      createSpan(row, { cls: "hueke-card-line-price", text: line.price });
    if (line.figure && !line.pair?.exchange) figure(row, line.figure, lineFigure);
    // The breakdown's names and the entities go on a row of their own under the line, so a
    // narrow card keeps the account and amount on one line.
    const lineChips = line.chips ?? [];
    const lineEntities = line.entities ?? [];
    if (lineChips.length + lineEntities.length > 0) {
      const chipsEl = createDiv(box, { cls: "hueke-card-chips hueke-card-line-chips" });
      for (const x of lineChips) createSpan(chipsEl, { cls: "hueke-card-item", text: x });
      for (const e of lineEntities) entityChip(chipsEl, e);
    }
  }
  if (c.more !== undefined && c.more > 0)
    createDiv(box, { cls: "hueke-card-more", text: t("card.morePostings", { count: c.more }) });
  const tags = c.tags ?? [];
  if (tags.length > 0) {
    const row = createDiv(box, { cls: "hueke-card-chips" });
    for (const x of tags) linkChip(row, x, "hueke-card-label");
  }
  if (c.footer !== undefined) createDiv(box, { cls: "hueke-card-more", text: c.footer });
  return item;
}

/** A line's account name; with `onOpen` it is a link that opens that, not the card. */
function accountName(el: HTMLElement, text: string, onOpen: (() => void) | undefined): void {
  const name = createSpan(el, { cls: "hueke-card-account-name", text });
  if (!onOpen) return;
  name.classList.add("hueke-link", "hueke-card-account-link");
  activatable(name, onOpen, "link", { inside: true });
}

/** A chip of the class `kind`; with `onOpen` it opens that, not the card. */
function linkChip(el: HTMLElement, a: CardEntity, kind: string): void {
  // The full text as a tooltip, as a long one is cut short.
  const chip = createSpan(el, {
    cls: `hueke-chip ${kind}`,
    text: a.text,
    attr: { title: a.title ?? a.text },
  });
  const open = a.onOpen;
  if (!open) return;
  chip.classList.add("hueke-link");
  activatable(chip, open, "link", { inside: true });
}

/**
 * A posting's cost and price as a card's or line's `price`, when it has them; with amounts
 * hidden, only whether each is a unit or total figure. They are as written; a posting `converted`
 * from a group ledger has nothing written in this ledger, so its cost and price are Core's, which
 * are totals: `{{…}}` and `@@ …`.
 */
export function withPrice(
  p: Posting,
  show: Presenter,
  converted = false,
): { readonly price?: string } {
  const price = priceText(p, show.hidden) ?? (converted ? totalsText(p, show) : undefined);
  return price === undefined ? {} : { price };
}

/** A posting's cost and price as Core gives them, totals, as a card writes them. */
function totalsText(p: Posting, show: Presenter): string | undefined {
  const parts = [
    ...(p.cost ? [rateText("cost", "total", show.amount(p.cost))] : []),
    ...(p.price ? [rateText("price", "total", show.amount(p.price))] : []),
  ];
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/** A figure's color: its tone's, else red when negative. */
function toneClass(f: Pick<Figure, "tone" | "negative" | "colorBlind">): string {
  if (f.tone === undefined) return f.negative ? " hueke-negative" : "";
  return toneClasses(f.tone, f.colorBlind === true);
}

/**
 * The classes of a tone, the heatmap's colors, blue and orange for the color-blind; none if
 * neutral.
 */
export function toneClasses(
  tone: "positive" | "negative" | "neutral",
  colorBlind: boolean,
): string {
  return ` hueke-tone-${tone}${colorBlind ? " is-color-blind" : ""}`;
}

/** Draws a figure in the cards' type of amounts. */
export const drawFigure = (el: HTMLElement, f: Figure): void => {
  figure(el, f, "");
};

export function figure(el: HTMLElement, f: Figure, cls: string): void {
  const span = createSpan(el, {
    cls: `hueke-amount ${cls}${f.parts ? "" : toneClass(f)}${f.derived === true ? " hueke-derived" : ""}`,
    ...((f.derived === true || f.exact !== undefined) && {
      attr: {
        title: [f.exact, f.derived === true ? t("transaction.breakdown.derived") : undefined]
          .filter((x) => x !== undefined)
          .join("\n"),
      },
    }),
  });
  // Amounts in several commodities, one per line, each in its own color when given as parts;
  // fractions in small type.
  const body = (el: HTMLElement): void => {
    if (!f.parts) {
      amountInto(el, f.text);
      return;
    }
    for (const p of f.parts)
      amountInto(
        createSpan(el, {
          cls: `hueke-figure-part${toneClass({ ...p, colorBlind: f.colorBlind === true })}`,
        }),
        p.text,
      );
  };
  if (f.lead === undefined) {
    body(span);
    return;
  }
  amountInto(createSpan(span, { cls: "hueke-figure-lead" }), f.lead);
  body(createSpan(span));
}
