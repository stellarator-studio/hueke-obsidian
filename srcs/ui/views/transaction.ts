// One transaction's details, in a dialog over the page: everything about it, its postings with
// all of theirs (state, times, entities, tags, comments, metadata, breakdown), and the only link
// to where it is written in the ledger file: the source, which opens the file there. Accounts open
// the account tab; plain tags and entities open the query tab on them; an obligation, or a tag of
// another scope, opens the linked records in a dialog above; a statement's closing transaction and
// a payment for a statement open the statement in the account tab. An event, with no postings,
// says so, with how many records carry the tag it defines, which open the query tab on it.

import {
  type Breakdown,
  type Figure,
  type Posting,
  type Reference,
  type Tag,
  type Transaction,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { entityLink, postingLink, statementLink, tagLink } from "../host";
import { statementOf } from "../../ledger/statements";
import { NO_FILTERS } from "../../ledger/filters";
import { transactionIndex } from "../../ledger/memo";
import { figureText, lineTotal, quantityText } from "../../ledger/breakdowns";
import type { Presenter } from "../../ledger/display";
import {
  postingNotes,
  postingReferences,
  referenceText,
  transactionNotes,
} from "../../ledger/notes";
import { placeOf, placeText, type Place } from "../../ledger/place";
import { postingOrder } from "../../ledger/sides";
import { statusOf } from "../../ledger/status";
import { isPadTransaction } from "../../ledger/assertions";
import { groupOf, pairedPayment, shownTransaction, withPayment } from "../../ledger/groups";
import { obligationOf, shownAccount } from "../../ledger/navigation";
import { linkedSubject } from "../../ledger/linked";
import { accountOpener, groupChip, subjectMark } from "./feed";
import { definedAnchor, isEvent, isWrittenId, membersOf } from "../../ledger/events";
import { kindChip, linkMark, type CardKind } from "./timeline";
import { anchorOfKey, keyOfPrimary, primaryOfKey, tagKey, tagText } from "../../ledger/tags";
import type { PageContext, PopupContent } from "./page";
import { statusIcon } from "./status";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { amountText, entityChip, factList, table, timeFact } from "./controls";

export class TransactionDetails implements PopupContent {
  constructor(readonly id: string) {}

  title(): string {
    return t("popup.transaction");
  }

  /**
   * With a kind's chip, such as Event, or a description: "Transaction |" small and faint, then
   * them; else "Transaction" alone.
   */
  heading(c: PageContext, el: HTMLElement): void {
    const written = transactionIndex(c.ledger).get(this.id);
    const tx = written && shownTransaction(c.ledger, written);
    if (!tx || !hasHeading(tx)) return;
    el.textContent = "";
    createSpan(el, { cls: "hueke-dialog-context", text: `${this.title()} |` });
    const kind = transactionKind(tx);
    if (kind) kindChip(el, kind);
    if (tx.description !== undefined && tx.description !== "")
      createSpan(el, { cls: "hueke-dialog-subject", text: tx.description });
  }

  render(c: PageContext, el: HTMLElement): void {
    const written = transactionIndex(c.ledger).get(this.id);
    if (!written) {
      // Such as after the ledger changed while the dialog was open.
      createDiv(el, { cls: "hueke-empty", text: t("transaction.none") });
      return;
    }
    // An actual payment and its converted transaction are one: the converted one's fields and
    // time, which Core moves to the payment's, the postings of both, and the payment's source.
    const shown = shownTransaction(c.ledger, written);
    const payment = pairedPayment(c.ledger, shown);
    const tx = withPayment(c.ledger, shown);
    // A description and a kind are in the dialog's title; without either, the title says
    // "Transaction" alone.
    const head = createDiv(el, { cls: "hueke-detail-head" });
    // Linked by tags of other scopes and on no obligation: the mark is here. On an obligation,
    // each posting on it has its mark.
    const whole = linkedSubject(c.ledger, tx);
    const top = whole.obligations.length === 0 ? subjectMark(c, whole).link : undefined;
    if (top) linkMark(head, top);
    if (head.childElementCount === 0) head.remove();
    // The comments read as the transaction's explanation, under its title.
    notes(el, transactionNotes(c.ledger, tx));
    const place = placeOf(c.ledger, tx.source, tx.span);

    const facts = createEl(el, "dl", { cls: "hueke-facts" });
    const fact = factList(facts);
    fact(t("transaction.effective"), undefined, (dd) => {
      timeFact(dd, tx.effective, c.ledger);
    });
    if (tx.accounting.literal !== tx.effective.literal)
      fact(t("transaction.accounting"), undefined, (dd) => {
        timeFact(dd, tx.accounting, c.ledger);
      });
    fact(t("transaction.status"), undefined, (dd) => {
      statusIcon(dd, statusOf(tx));
      dd.append(t(`status.${statusOf(tx)}`));
    });
    // Generated IDs (`~3`, `shared:tokyo-2025:~3`) change when records are added before them; only
    // anchors written on the record are shown.
    // A statement's closing transaction, whose ID is its period anchor, leads to the statement.
    const closes = isWrittenId(tx.id) ? statementOf(c.ledger, tx.id) : undefined;
    if (closes)
      fact(t("transaction.id"), undefined, (dd) => {
        activatable(createSpan(dd, { cls: "hueke-link", text: `%${tx.id}` }), () => {
          c.open(statementLink(closes.account, closes.statement));
        });
      });
    else if (isWrittenId(tx.id)) fact(t("transaction.id"), `%${tx.id}`);
    // The primary tag first among the tags, in its own style; it opens the tag as they do.
    const { primaryTag } = tx;
    if (primaryTag !== undefined || tx.tags.length > 0)
      fact(t("transaction.tags"), undefined, (dd) => {
        if (primaryTag !== undefined) {
          const chip = createSpan(dd, {
            cls: "hueke-chip hueke-primary-tag hueke-link",
            text: `^${primaryTag}`,
            attr: { title: t("transaction.primaryTag") },
          });
          chip.addEventListener("click", () => {
            c.open(tagLink(keyOfPrimary(primaryTag)));
          });
        }
        tagChips(c, dd, tx.tags);
      });
    if (tx.refs.length > 0)
      fact(t("transaction.entities"), undefined, (dd) => {
        entityChips(c, dd, tx.refs);
      });
    for (const [key, value] of Object.entries(tx.meta)) fact(key, value);
    // The source as one link that opens the ledger file there.
    if (place)
      fact(t("transaction.source"), undefined, (dd) => {
        sourceLink(c, dd, place);
      });
    if (payment) {
      const paid = placeOf(c.ledger, payment.source, payment.span);
      fact(t("transaction.payment"), undefined, (dd) => {
        timeFact(dd, payment.effective, c.ledger);
        if (paid) sourceLink(c, dd, paid);
      });
    }

    createEl(el, "h4", { text: t("transaction.postings") });
    if (isEvent(tx)) {
      eventMembers(c, el, tx);
      return;
    }
    const list = createDiv(el, { cls: "hueke-postings" });
    // Where the money came from first, then where it went, as the cards list them.
    for (const p of postingOrder(c.ledger, tx.postings)) posting(c, list, tx, p);
  }
}

/** Where a record is written, as one link that opens the ledger file there. */
export function sourceLink(c: PageContext, el: HTMLElement, place: Place): void {
  const open = createSpan(el, {
    cls: "hueke-link hueke-source",
    attr: { title: t("transaction.openSource") },
  });
  createSpan(open, { cls: "hueke-source-text", text: placeText(place) });
  icon(createSpan(open, { cls: "hueke-source-icon" }), "external-link");
  activatable(open, () => {
    c.host.reveal(place);
  });
}

/**
 * The chip of a transaction's kind in its title: an event or what a Balance's pad generated; none
 * else. A transaction converted from a group ledger has its chip on its shared account.
 */
function transactionKind(tx: Transaction): CardKind | undefined {
  if (isEvent(tx)) return { text: t("event.kind"), cls: "hueke-kind-event" };
  if (isPadTransaction(tx)) return { text: "balance", cls: "hueke-kind-balance" };
  return undefined;
}

/** Whether the dialog's title says what the transaction is: it has a description or a kind. */
function hasHeading(tx: Transaction): boolean {
  return (
    (tx.description !== undefined && tx.description !== "") || transactionKind(tx) !== undefined
  );
}

/** Comments or messages, each a line under a title. */
export function notes(el: HTMLElement, list: readonly string[]): void {
  for (const note of list) createDiv(el, { cls: "hueke-detail-note", text: note });
}

/**
 * In place of an event's postings: that it has none, and how many records carry the tag it
 * defines, as a link to the query tab on it.
 */
function eventMembers(c: PageContext, el: HTMLElement, tx: Transaction): void {
  createDiv(el, { cls: "hueke-empty", text: t("event.noPostings") });
  const anchor = definedAnchor(tx);
  if (anchor === undefined) return;
  const key = keyOfPrimary(anchor);
  const { count } = membersOf(c.ledger, key);
  if (count === 0) return;
  const link = createDiv(el, {
    cls: "hueke-link hueke-event-members",
    text: t("event.members", { count }),
  });
  activatable(link, () => {
    c.open(tagLink(key));
  });
}

function posting(c: PageContext, el: HTMLElement, tx: Transaction, p: Posting): void {
  const { show } = c;
  const box = createDiv(el, { cls: "hueke-posting" });
  const head = createDiv(box, { cls: "hueke-card-head" });
  const account = createDiv(head, { cls: "hueke-card-title hueke-link" });
  // A posting's state is shown only where it differs from the transaction's.
  if (statusOf(tx, p) !== statusOf(tx)) statusIcon(account, statusOf(tx, p));
  // Up to the obligation account: an obligation's own name is never shown.
  const shown = shownAccount(c.ledger, p.account);
  account.append(shown);
  // On the shared account of a converted transaction, after it, the group ledger it came from.
  const group = groupOf(c.ledger, tx);
  if (group?.account === p.account) kindChip(account, groupChip(group.name), true);
  // On an obligation, the account and its state are one link to its linked records.
  account.addEventListener(
    "click",
    accountOpener(
      c,
      p.account,
      () => {
        c.open(postingLink(shown, NO_FILTERS, p.id));
      },
      tx,
    ),
  );
  if (obligationOf(c.ledger, p.account) !== undefined) {
    const { link } = subjectMark(c, linkedSubject(c.ledger, tx, [p]));
    // The account opens them already: the state is part of that link.
    if (link)
      linkMark(account, { ...(link.settled !== undefined && { settled: link.settled }) }, true);
  }
  amountText(head, show, p.amount, p.account, { tag: "div", cls: "hueke-amount" });
  notes(box, postingNotes(c.ledger, p));

  const facts = createEl(box, "dl", { cls: "hueke-facts hueke-posting-facts" });
  const fact = factList(facts);
  if (p.price) fact(t("transaction.price"), show.amount(p.price));
  if (p.cost) fact(t("transaction.cost"), show.amount(p.cost));
  if (p.effective.literal !== tx.effective.literal)
    fact(t("transaction.effective"), undefined, (dd) => {
      timeFact(dd, p.effective, c.ledger);
    });
  if (isWrittenId(p.id)) fact(t("transaction.id"), `%${p.id}`);
  const refs = postingReferences(tx, p);
  if (refs.length > 0)
    fact(t("transaction.entities"), undefined, (dd) => {
      entityChips(c, dd, refs);
    });
  // A posting's tags include its transaction's, shown once above.
  const inherited = new Set(tx.tags.map(tagKey));
  const own = p.tags.filter((x) => !inherited.has(tagKey(x)));
  if (own.length > 0)
    fact(t("transaction.tags"), undefined, (dd) => {
      tagChips(c, dd, own);
    });
  for (const [key, value] of Object.entries(p.meta)) fact(key, value);
  if (facts.childElementCount === 0) facts.remove();

  if (p.breakdown.length > 0) breakdown(box, p.breakdown, show, p.account);
}

/**
 * The breakdown lines as a table: name, quantity, unit price, total, the figures written as
 * amounts are (`figureText`). A total that is not written but follows from quantity × unit price
 * is worked out, and shown as derived. The unit price and total take the sign the posting's
 * `account` shows its amounts with, flipped for income and expense as set, and are marked
 * negative as it is. The unit price is flipped too, unlike a posting's price, which is a rate
 * whose sign the posting's amount carries: a breakdown's quantity is not money and keeps its
 * sign, so quantity × unit price still makes the total shown. With amounts hidden,
 * they are `HIDDEN`; the quantity is not money and stays.
 */
function breakdown(
  el: HTMLElement,
  lines: readonly Breakdown[],
  show: Presenter,
  account: string,
): void {
  createDiv(el, { cls: "hueke-sub hueke-breakdown-title", text: t("transaction.breakdown") });
  const body = table(
    el,
    [
      t("transaction.breakdown.name"),
      t("transaction.breakdown.quantity"),
      t("transaction.breakdown.unitPrice"),
      t("transaction.breakdown.total"),
    ],
    "hueke-breakdown",
    [1, 2, 3],
  );
  const figure = (f: Figure | undefined): string => (f ? figureText(f, show, account) : "");
  // Marked negative as the posting's amount is, by the sign shown for the account.
  const negative = (f: Figure | undefined): string =>
    f && show.negative({ value: f.value, commodity: f.commodity ?? "" }, account)
      ? " hueke-negative"
      : "";
  for (const b of lines) {
    const row = createEl(body, "tr");
    createEl(row, "td", { text: b.name });
    createEl(row, "td", {
      cls: "hueke-amount",
      text: b.quantity ? quantityText(b.quantity) : "",
    });
    createEl(row, "td", {
      cls: `hueke-amount${negative(b.unitPrice)}`,
      text: figure(b.unitPrice),
    });
    const sum = lineTotal(b);
    const derived = sum?.derived === true;
    const total = createEl(row, "td", {
      cls: `hueke-amount${negative(sum)}${derived ? " hueke-derived" : ""}`,
      text: figure(sum),
    });
    if (derived) total.setAttribute("title", t("transaction.breakdown.derived"));
  }
}

/**
 * Tag chips that open the tag: a plain tag's query; a payment's statement; another scope's linked
 * records, by anchor, except `system`'s.
 */
function tagChips(c: PageContext, el: HTMLElement, tags: readonly Tag[]): void {
  for (const x of tags) {
    // A `system` tag marks what Core generates, such as a pad's transaction; it links nothing.
    if (x.scope === "system") {
      createSpan(el, { cls: "hueke-chip", text: tagText(x) });
      continue;
    }
    const chip = createSpan(el, { cls: "hueke-chip hueke-link", text: tagText(x) });
    const key = tagKey(x);
    // A payment for a statement, `#statement:card/2026-10`, leads to that statement.
    const paid = x.scope === "statement" ? statementOf(c.ledger, anchorOfKey(key)) : undefined;
    chip.addEventListener("click", () => {
      if (paid) c.open(statementLink(paid.account, paid.statement));
      // A group ledger's `#shared:<name>` groups records as a plain tag does.
      else if (primaryOfKey(key) !== undefined) c.open(tagLink(key));
      else c.popup({ kind: "linked", subject: { obligations: [], anchors: [anchorOfKey(key)] } });
    });
  }
}

/** Entity chips that open the entity. */
function entityChips(c: PageContext, el: HTMLElement, refs: readonly Reference[]): void {
  for (const r of refs)
    entityChip(el, {
      text: referenceText(r),
      onOpen: () => {
        c.open(entityLink(r.entity));
      },
    });
}
