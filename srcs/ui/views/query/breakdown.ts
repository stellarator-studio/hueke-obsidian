// The query tab with a breakdown condition: every breakdown line with one of the names, to track
// an item: when, at which shop, at what unit price and total, whichever account its posting is in.
// The lines come from Core's listing (hueke docs/core/query.md, "Breakdown lines"), under the
// other conditions too; the commodity condition reads the commodity the line is written in. Above
// the timeline, how many lines there are and their totals by commodity, never converted.

import { timeOnAxis, timeText, type BreakdownLineRow, type Hueke } from "@hueke/hueke";
import { t } from "../../../i18n";
import {
  breakdownsByUse,
  figureText,
  lineInCommodities,
  lineTotal,
  quantityText,
  totalsByCommodity,
  type BreakdownName,
} from "../../../ledger/breakdowns";
import { countsInStatus, filtered, list, type Filters } from "../../../ledger/filters";
import { postingReferences } from "../../../ledger/notes";
import { byDate, newestFirst, timeOf, zonesOf } from "../../../ledger/timeline";
import { shownAccount } from "../../../ledger/navigation";
import { createDiv, createEl } from "../../dom";
import { accountLink, calendarLink } from "../../host";
import { countedItems, type PickerItem } from "../pickers/items";
import { accountOpener, entityChips, transactionTitle } from "../feed";
import { card, dayMarker, lazyDays, timeline, type LazyDays } from "../timeline";
import type { Order, PageContext } from "../context";

/** A line with the date it is listed on: its posting's time on the axis, as written. */
interface Dated {
  readonly date: string;
  readonly row: BreakdownLineRow;
}

/** The ledger's breakdown names for a picker, those with the most lines first, with the count. */
export function breakdownItems(ledger: Hueke): PickerItem[] {
  return countedItems(breakdownsByUse(ledger), nameItem, (x) => x.count);
}

/**
 * The lines the conditions match, the breakdown condition's names among them, in the commodities
 * chosen, as totals and a timeline; says so when there are none. Throws on time text the API
 * cannot read.
 */
export function breakdownLines(
  c: PageContext,
  el: HTMLElement,
  filters: Filters,
  order: Order,
  lazy: LazyDays,
): void {
  const axis = filters.axis === "" ? "effective" : filters.axis;
  const chosen = list(filters.commodity);
  const lines: Dated[] = filtered(c.ledger, filters)
    .breakdownLines()
    .filter(
      (r) => lineInCommodities(r.line, chosen) && countsInStatus(c.ledger, filters, r.transaction),
    )
    .map((row) => ({
      date: timeText(timeOnAxis(row.transaction, row.posting, axis), c.ledger.settings.timezone),
      row,
    }));
  if (lines.length === 0) {
    createDiv(el, { cls: "hueke-empty", text: t("breakdown.empty") });
    return;
  }
  const section = createDiv(el, { cls: "hueke-section" });
  createEl(section, "h4", { text: t("breakdown.count", { count: lines.length }) });
  // Each line's total added with the sign its posting's account shows, as the cards show it.
  const totals = totalsByCommodity(
    lines.map((x) => x.row.line),
    (total, i) =>
      c.show.shown(
        { value: total.value, commodity: total.commodity ?? "" },
        lines[i]?.row.posting.account,
      ).value,
  );
  if (totals.length > 0)
    createDiv(section, {
      cls: "hueke-sub hueke-breakdown-totals",
      text: t("breakdown.total", {
        totals: totals.map((x) => figureText(x, c.show)).join(" · "),
      }),
    });
  const line = timeline(section);
  const days = byDate(lines);
  lazyDays(
    line,
    order === "desc" ? newestFirst(days) : days,
    (day) => {
      dayMarker(line, day.date, undefined, (d) => {
        c.open(calendarLink(d));
      });
      for (const x of day.items) lineCard(c, line, x, filters);
    },
    lazy,
  );
}

function nameItem(x: BreakdownName): PickerItem {
  return { id: x.name, label: x.name };
}

/**
 * One line as a card: the time and the entities of its posting, its transaction's description,
 * its total (derived ones faint), its quantity and unit price, and its posting's account, which
 * opens the account with the other conditions kept. The card opens the transaction.
 */
function lineCard(c: PageContext, el: HTMLElement, x: Dated, filters: Filters): void {
  const { transaction, posting, line } = x.row;
  const time = timeOf(x.date);
  const [zone] = zonesOf(x.date, c.ledger.settings.timezone);
  const total = lineTotal(line);
  const account = shownAccount(c.ledger, posting.account);
  const quantity = line.quantity ? quantityText(line.quantity) : undefined;
  const unitPrice = line.unitPrice
    ? figureText(line.unitPrice, c.show, posting.account)
    : undefined;
  const note = [quantity, unitPrice].filter((s) => s !== undefined).join(" × ");
  card(el, {
    ...(time !== undefined && { time }),
    ...(zone !== undefined && { zone }),
    title: transactionTitle(c.ledger, transaction),
    entities: entityChips(c, postingReferences(transaction, posting)),
    ...(total && {
      figure: {
        text: figureText(total, c.show, posting.account),
        // As the figure is shown: the rounded value's sign for the account, none with hidden
        // amounts.
        negative: c.show.negative(
          { value: total.value, commodity: total.commodity ?? "" },
          posting.account,
        ),
        derived: total.derived,
      },
    }),
    note,
    accounts: [
      {
        text: account,
        onOpen: accountOpener(c, posting.account, () => {
          c.open(accountLink(account, filters));
        }),
      },
    ],
    lines: [],
    onOpen: () => {
      c.popup({ kind: "transaction", id: transaction.id });
    },
  });
}
