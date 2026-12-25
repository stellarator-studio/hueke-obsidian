// One account in the account tab: its postings, its sub-accounts' included, on a timeline by date
// with a running balance, and above it the net change of each day as a calendar heatmap in one
// commodity; clicking a day scrolls the timeline to it. The commodity condition keeps only
// postings in those commodities. The running balance starts from the balance before the period;
// the timeline draws the newest days first and the older ones as it scrolls. The Balance
// assertions on the account and under it stand at the end of their day, a pad's generated
// transaction on its Balance's card.

import {
  compareValues,
  inAccount,
  negateValue,
  type Axis,
  type Posting,
  type Transaction,
} from "@hueke/hueke";
import { t } from "../../../i18n";
import { accountViewMeta } from "../../../ledger/account";
import { sumByCommodity } from "../../../ledger/amounts";
import { assertions, balanceIndex, balanceTime, type Assertion } from "../../../ledger/assertions";
import { percentileRank, rankSize, todayIn } from "../../../ledger/calendar";
import { filtered, inCommodities, list, type Filters } from "../../../ledger/filters";
import { pairedPostings } from "../../../ledger/groups";
import { keyOfTag } from "../../../ledger/tags";
import { isBelow, shownAccount } from "../../../ledger/navigation";
import { flatPostings, runningBalances } from "../../../ledger/register";
import { postingRows, type PostingRow } from "../../../ledger/rows";
import { atEndOfDay, byDate, newestFirst } from "../../../ledger/timeline";
import { dailySums, mostUsedCommodity } from "../../../ledger/trend";
import { accountLink, calendarLink, type TimelineFocus } from "../../host";
import type { Order, PageContext } from "../context";
import { heatmap, type HeatDay } from "../charts/heatmap";
import { tabStrip } from "../controls";
import { accountOpener, assertionCard, postingCard } from "../feed";
import {
  cardOnTimeline,
  DAY,
  dayMarker,
  dayOnTimeline,
  lazyDays,
  timeline,
  type LazyDays,
} from "../timeline";
import { createDiv, createEl } from "../../dom";

/** One account with the account tab's conditions, and how its timeline is drawn. */
interface AccountView {
  readonly account: string;
  /** The record to scroll to: a Balance assertion or a posting. */
  readonly focus?: TimelineFocus;
  /** Called once the view tried to scroll to `focus`, whether it was there or not. */
  readonly onFocused?: () => void;
  readonly filters: Filters;
  readonly order: Order;
  readonly lazy: LazyDays;
  /** The commodity of the heatmap, chosen on its tabs; "" for the default. */
  readonly commodity: string;
  setCommodity(commodity: string): void;
}

/**
 * The account's change by day, then its postings and Balance assertions on a timeline; says
 * so when there are none.
 */
export function accountPostings(c: PageContext, el: HTMLElement, v: AccountView): void {
  const { ledger } = c;
  const { account, filters } = v;
  const axis = filters.axis === "" ? "effective" : filters.axis;
  const chosen = inCommodities(filters);
  const inCommodity = (p: Posting): boolean => chosen(p.amount.commodity);
  const postingsUnder = (f: Filters): Posting[] =>
    pairedPostings(
      ledger,
      flatPostings(ledger, filtered(ledger, f, [account]), true, axis).filter(inCommodity),
      axis,
    );
  const postings = postingsUnder(filters);
  const shownAssertions = accountAssertions(c, account, filters, axis);
  // The metadata the account's own `view_meta` names, on every posting card.
  const metaKeys = accountViewMeta(ledger, account);
  if (postings.length === 0 && shownAssertions.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
    return;
  }
  // The running balance starts from the balance before the period.
  const counted =
    filters.period.trim() === "" ? postings : postingsUnder({ ...filters, period: "" });
  const running = runningBalances(counted);
  // The heatmap goes above the timeline, but is drawn after it, as clicking a day scrolls to it.
  const heatSlot = createDiv(el);

  // A pad's generated transaction is shown on its Balance's card, not as postings of its own.
  const padded = new Map<Transaction, Assertion>();
  for (const a of shownAssertions) if (a.padding) padded.set(a.padding, a);
  const rows = postingRows(ledger, postings, axis).filter((r) => !padded.has(r.transaction));
  const section = createDiv(el, { cls: "hueke-section" });
  createEl(section, "h4", { text: t("account.summary", { count: postings.length }) });
  const line = timeline(section);
  // Oldest first: within a day in time order, the Balances last. Newest first reverses both.
  const byDay = atEndOfDay<PostingRow, Assertion>(
    byDate(rows),
    shownAssertions.map((a) => ({ date: a.date, item: a })),
  );
  const days = v.order === "desc" ? newestFirst(byDay) : byDay;
  // A posting whose transaction has a chosen tag as its primary tag shows it.
  const tags = list(filters.tag).map(keyOfTag);
  /** What is under the account shown, relative to it; the account itself is "". */
  const relative = (id: string): string => {
    // An obligation is shown as its obligation account: on that account itself, no chip.
    const sub = shownAccount(ledger, id);
    return isBelow(sub, account) ? sub.slice(account.length + 1) : "";
  };
  const reveal = lazyDays(
    line,
    days,
    (day) => {
      dayMarker(line, day.date, undefined, (d) => {
        c.open(calendarLink(d));
      });
      for (const item of day.items) {
        if ("balance" in item) {
          assertionCard(c, line, item, { filters });
          continue;
        }
        const r = item;
        // Only what is under the account shown gets a chip; the account itself, or an
        // obligation shown as the account above it, does not.
        const sub = relative(r.posting.account);
        const balance = running.get(r.posting);
        postingCard(c, line, r, {
          marked: tags,
          metaKeys,
          // A posting on a sub-account names it, as a chip that moves into it.
          ...(sub !== "" && {
            account: {
              text: sub,
              title: shownAccount(ledger, r.posting.account),
              // On an obligation it opens the obligation's linked records.
              onOpen: accountOpener(
                c,
                r.posting.account,
                () => {
                  c.open(accountLink(shownAccount(ledger, r.posting.account), filters));
                },
                r.transaction,
              ),
            },
          }),
          ...(balance && { running: balance }),
        });
      }
    },
    v.lazy,
  );
  heat(c, heatSlot, v, axis, postings, (date) => {
    // Drawing the days up to it first, if they are not yet.
    const index = days.findIndex((d) => d.date === date);
    if (index === -1) return;
    reveal(index);
    dayOnTimeline(line, date);
  });
  if (!heatSlot.hasChildNodes()) heatSlot.remove();
  if (v.focus !== undefined) {
    const { focus } = v;
    // A posting a pad generated is on its Balance's card.
    const isTarget = (x: PostingRow | Assertion): boolean =>
      "balance" in focus
        ? "balance" in x && x.balance === ledger.balances[focus.balance]
        : "balance" in x
          ? x.padding?.postings.some((p) => p.id === focus.posting) === true
          : x.posting.id === focus.posting;
    // Drawing the days up to its day first, if they are not yet.
    const index = days.findIndex((d) => d.items.some(isTarget));
    if (index !== -1) reveal(index);
    const item = days[index]?.items.find(isTarget);
    const selector =
      item === undefined
        ? undefined
        : "balance" in item
          ? `[data-balance="${String(balanceIndex(ledger).get(item.balance) ?? -1)}"]`
          : `[data-posting="${CSS.escape(item.posting.id)}"]`;
    if (selector === undefined) v.onFocused?.();
    else
      cardOnTimeline(line, selector, () => {
        v.onFocused?.();
      });
  }
}

/**
 * The Balance assertions on the account and under it that meet the conditions. A Balance's
 * point is on the effective axis, and it has no tags: with the accounting axis or a tag chosen
 * there are none. With entities chosen, only those limited to one of them.
 */
function accountAssertions(c: PageContext, account: string, f: Filters, axis: Axis): Assertion[] {
  if (axis === "accounting" || list(f.tag).length > 0) return [];
  const chosen = inCommodities(f);
  const who = list(f.who);
  const inTime = balanceTime(c.ledger, f);
  return assertions(
    c.ledger,
    c.diagnostics,
    (b) =>
      inAccount(b.account, account) &&
      chosen(b.amount.commodity) &&
      (who.length === 0 || (b.entity !== undefined && who.includes(b.entity))) &&
      inTime(b.effective.localDate),
  );
}

/**
 * The commodities of the postings listed as tabs, each with its total, and the net change of
 * each day as a calendar heatmap in the one whose tab is chosen: else the one the condition
 * chooses, else the one most postings are in. A day's change is the postings listed on it added
 * up, on the day the timeline lists them; its color is its side of zero as shown, and the size
 * of the change among the days with one. From the first such day to the last, or to today when
 * no time is chosen. Clicking a day runs `jump` with it.
 */
function heat(
  c: PageContext,
  el: HTMLElement,
  v: AccountView,
  axis: Axis,
  postings: readonly Posting[],
  jump: (date: string) => void,
): void {
  const { ledger, show } = c;
  const { account, filters } = v;
  // Each commodity of the postings listed, with its total, as a tab that shows it.
  const totals = sumByCommodity(postings.map((p) => p.amount));
  if (totals.size === 0) return;
  const chosen = list(filters.commodity);
  const commodity = totals.has(v.commodity)
    ? v.commodity
    : chosen.length === 1
      ? chosen[0]
      : mostUsedCommodity(postings);
  if (commodity === undefined) return;
  const box = createDiv(el, { cls: "hueke-section hueke-account-heat" });
  tabStrip(
    box,
    [...totals].map(([id, value]) => [id, show.amount({ value, commodity: id }, account)] as const),
    commodity,
    (id) => {
      v.setCommodity(id);
      c.redraw();
    },
  );
  // A posting written with a period rather than a day, such as a month, is on no day.
  const sums = [...dailySums(ledger, postings, axis, commodity)].filter(([date]) => DAY.test(date));
  const first = sums[0]?.[0];
  let last = sums.at(-1)?.[0];
  if (first === undefined || last === undefined) return;
  const timed = filters.period.trim() !== "" || filters.at.trim() !== "";
  const now = todayIn(ledger);
  if (!timed && now > last) last = now;
  // The size of a change is its distance from zero, compared as Core compares values.
  const size = (value: string): string =>
    compareValues(value, "0") < 0 ? negateValue(value) : value;
  const rank = percentileRank(
    sums.filter(([, value]) => compareValues(value, "0") !== 0).map(([, value]) => size(value)),
    compareValues,
  );
  const days = new Map<string, HeatDay>(
    sums.map(([date, value]) => {
      const amount = { value, commodity };
      // A day whose change is written as zero, such as `0.00`, is neutral, as its tooltip says.
      const level =
        compareValues(show.rounded(amount).value, "0") === 0
          ? undefined
          : {
              // The side as shown, signs flipped or not; `negative` is never true with amounts
              // hidden, and the colors stay.
              side:
                compareValues(show.shown(amount, account).value, "0") < 0
                  ? ("negative" as const)
                  : ("positive" as const),
              step: rankSize(rank(size(value))),
            };
      // Hidden amounts leave the date alone; the colors still show the days.
      const title = show.hidden ? date : `${date} · ${show.amount(amount, account)}`;
      return [date, { ...(level && { level }), title }] as const;
    }),
  );
  heatmap(box, {
    colorBlind: c.host.settings().colorBlind,
    first,
    last,
    weekStart: ledger.settings.weekStart,
    days,
    name: t("account.heat", { commodity }),
    onChoose: jump,
  });
}
