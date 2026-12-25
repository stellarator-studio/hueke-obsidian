// One transaction's details, in a dialog over the page: everything about it, its postings with
// all of theirs (state, times, entities, tags, comments, metadata, breakdown), and the only link
// to where it is written in the ledger file: the source, which opens the file there. Accounts open
// the account tab; plain tags and entities open the query tab on them; an obligation, or a tag of
// another scope, opens the linked records in a dialog above; a statement's closing transaction and
// a payment for a statement open the statement in the reconcile tab. An event, with no postings,
// says so, with how many records carry the tag it defines, which open the query tab on it. It is
// laid out as the transaction form (form.ts), to read only.

import {
  removeTransaction,
  type Breakdown,
  type Figure,
  type Hueke,
  type Posting,
  type Reference,
  type Tag,
  type TextPatch,
  type Transaction,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { entityLink, postingLink, statementLink, tagLink, type MenuItem } from "../host";
import { statementOf } from "../../ledger/statements";
import { NO_FILTERS } from "../../ledger/filters";
import { transactionIndex } from "../../ledger/memo";
import { figureText, lineTotal, quantityText } from "../../ledger/breakdowns";
import type { Presenter } from "../../ledger/display";
import { postingNotes, referenceLabel, referenceText, transactionNotes } from "../../ledger/notes";
import { placeOf, placeText, type Place } from "../../ledger/place";
import { postingOrder } from "../../ledger/sides";
import { statusOf } from "../../ledger/status";
import { accountMarker } from "../../ledger/tree";
import { isPadTransaction } from "../../ledger/assertions";
import { groupOf, pairedPayment, shownTransaction, withPayment } from "../../ledger/groups";
import { obligationOf, shownAccount } from "../../ledger/navigation";
import { linkedSubject } from "../../ledger/linked";
import { accountOpener, groupChip, periodKind, subjectMark } from "./feed";
import { definedAnchor, isEvent, isWrittenId, membersOf } from "../../ledger/events";
import { kindChip, linkMark, type CardKind } from "./timeline";
import { anchorOfKey, keyOfPrimary, primaryOfKey, tagKey, tagText } from "../../ledger/tags";
import { metadataFacts } from "./metadata";
import type { PageContext, PopupContent } from "./context";
import { inlineFacts, noteBlock, readForm, readRow, timeInto } from "./read-form";
import { statusIcon } from "./status";
import { activatable, createDiv, createEl, createSpan } from "../dom";
import { icon } from "../icons";
import { amountInto, amountText, button, entityChip, iconButton, table } from "./controls";
import {
  isChangeable,
  isPosted,
  markPatches,
  occurrencePatches,
  ruleOf,
} from "../../ledger/periods";
import { canRefund } from "../../ledger/refunds";
import { targetFile } from "../../ledger/write";
import { WriteFlow } from "./write";

/** The module a period Core posted is written to. */
const fileFor = (c: PageContext): string => targetFile(c.ledger, c.host.settings().transactionFile);

export class TransactionDetails implements PopupContent {
  /** A change of occurrence or removing, waiting to be written or dropped. */
  #pending: Pending | undefined;
  /** Writing the pending change. */
  readonly #flow = new WriteFlow();
  /** Writing the cleared mark. */
  readonly #marks = new WriteFlow();

  constructor(readonly id: string) {}

  title(): string {
    return t("popup.transaction");
  }

  /** "Transaction" small and faint: the description is where the form has it. */
  heading(_c: PageContext, el: HTMLElement): void {
    el.textContent = "";
    createSpan(el, { cls: "hueke-dialog-context", text: this.title() });
  }

  render(c: PageContext, el: HTMLElement): void {
    const written = transactionIndex(c.ledger).get(this.id);
    if (!written) {
      // Such as after the ledger changed while the dialog was open.
      createDiv(el, { cls: "hueke-empty", text: t("transaction.none") });
      return;
    }
    this.#waiting(c, el, written);
    // An actual payment and its converted transaction are one: the converted one's fields and
    // time, which Core moves to the payment's, the postings of both, and the payment's source.
    const shown = shownTransaction(c.ledger, written);
    const payment = pairedPayment(c.ledger, shown);
    const tx = withPayment(c.ledger, shown);
    const head = createDiv(el, { cls: "hueke-detail-head" });
    // Linked by tags of other scopes and on no obligation: the mark is here. On an obligation,
    // each posting on it has its mark.
    const whole = linkedSubject(c.ledger, tx);
    const top = whole.obligations.length === 0 ? subjectMark(c, whole).link : undefined;
    if (top) linkMark(head, top);
    if (head.childElementCount === 0) head.remove();
    details(c, readForm(el), tx, payment);
  }

  /**
   * Beside the dialog's ×: what changes a transaction written in the ledger: editing it, the
   * cleared mark of an occurred one, and a menu that copies it into a new one, refunds it with one,
   * changes its occurrence and removes it.
   */
  tools(c: PageContext, el: HTMLElement): void {
    const tx = transactionIndex(c.ledger).get(this.id);
    if (!tx) return;
    this.#settle(tx);
    const busy = this.#flow.busy || this.#marks.busy;
    if (!isChangeable(c.ledger, tx)) return;
    const buttons: HTMLButtonElement[] = [];
    buttons.push(
      iconButton(el, "pencil", t("form.edit"), () => {
        c.popup({ kind: "form", seed: { mode: "edit", id: tx.id } });
      }),
    );
    if (tx.occurrence === "occurred") {
      const cleared = tx.status === "cleared";
      // Only marks change, which Core keeps valid: written without a check.
      const mark = iconButton(
        el,
        "check-circle-2",
        t(cleared ? "transaction.unmark" : "transaction.mark"),
        () => {
          void this.#marks.run(
            c,
            () => markPatches(c.ledger, fileFor(c), tx, undefined, cleared ? "none" : "cleared"),
            { check: false },
          );
        },
      );
      mark.classList.toggle("is-active", cleared);
      mark.classList.add("hueke-mark-cleared");
      mark.setAttribute("aria-pressed", String(cleared));
      buttons.push(mark);
    }
    const more = iconButton(el, "more-horizontal", t("transaction.more"), () => {
      const occurrence = (o: Occurrence, icon: string): MenuItem => ({
        title: t(`transaction.occurrence.${o}`),
        icon,
        checked: tx.occurrence === o,
        group: "occurrence",
        onClick: () => {
          if (tx.occurrence !== o) this.#start(c, tx, { kind: "occurrence", occurrence: o });
        },
      });
      c.host.showMenu(
        [
          {
            title: t("form.copy"),
            icon: "copy",
            checked: false,
            group: "copy",
            onClick: () => {
              c.popup({ kind: "form", seed: { mode: "copy", id: tx.id } });
            },
          },
          ...(canRefund(c.ledger, tx)
            ? [
                {
                  title: t("form.refund"),
                  icon: "undo-2",
                  checked: false,
                  group: "copy",
                  onClick: () => {
                    c.popup({ kind: "form", seed: { mode: "refund", id: tx.id } });
                  },
                },
              ]
            : []),
          occurrence("occurred", "circle"),
          occurrence("planned", "clock"),
          occurrence("cancelled", "ban"),
          // Nothing is written of a period Core posted: cancelling it is what takes it out.
          ...(isPosted(tx)
            ? []
            : [
                {
                  title: t("transaction.remove"),
                  icon: "trash-2",
                  checked: false,
                  group: "remove",
                  onClick: () => {
                    this.#start(c, tx, { kind: "remove" });
                  },
                },
              ]),
        ],
        more,
      );
    });
    buttons.push(more);
    for (const b of buttons) b.disabled = busy;
  }

  /**
   * After a reload the ID may name another transaction, or this one changed: what waited for it is
   * dropped.
   */
  #settle(tx: Transaction): void {
    if (!this.#pending || this.#pending.origin === JSON.stringify(tx.origin)) return;
    this.#pending = undefined;
    this.#flow.reset();
  }

  /** Core's patches for what is asked. */
  #make(c: PageContext, tx: Transaction, asked: Asked): readonly TextPatch[] | TextPatch {
    return asked.kind === "remove"
      ? removeTransaction(c.ledger, { id: tx.id })
      : occurrencePatches(c.ledger, fileFor(c), tx, asked.occurrence);
  }

  /**
   * A change of occurrence is checked first and, when that finds problems, waits at the top with
   * them; removing always asks first, with what the check found.
   */
  #start(c: PageContext, tx: Transaction, asked: Asked): void {
    this.#pending = { ...asked, origin: JSON.stringify(tx.origin) };
    this.#flow.reset();
    const make = (): readonly TextPatch[] | TextPatch => this.#make(c, tx, asked);
    if (asked.kind === "remove") void this.#flow.check(c, make);
    else
      void this.#flow.run(c, make, {
        check: true,
        onWritten: () => {
          this.#pending = undefined;
        },
      });
  }

  /** Why the cleared mark was not written, and the change that waits, with what goes on with it. */
  #waiting(c: PageContext, el: HTMLElement, tx: Transaction): void {
    if (!isChangeable(c.ledger, tx)) return;
    this.#settle(tx);
    this.#marks.draw(el);
    const pending = this.#pending;
    if (!pending) return;
    const ask = createDiv(el, { cls: "hueke-detail-remove" });
    createDiv(ask, {
      text:
        pending.kind === "remove"
          ? t("transaction.remove.ask")
          : t(`transaction.occurrence.${pending.occurrence}`),
    });
    this.#flow.draw(ask);
    const row = createDiv(ask, { cls: "hueke-form-buttons" });
    // Removing waits for its check; a change of occurrence is here only once the check found
    // something, or Core refused it.
    const ready =
      this.#flow.problems !== undefined && (pending.kind === "remove" || this.#flow.found);
    if (ready) {
      const write = button(row, t(this.#flow.found ? "write.anyway" : "transaction.remove"), () => {
        void this.#flow.run(c, () => this.#make(c, tx, pending), {
          check: true,
          onWritten: () => {
            this.#pending = undefined;
            if (pending.kind === "remove") c.close();
          },
        });
      });
      write.classList.add(pending.kind === "remove" ? "mod-warning" : "mod-cta");
      write.disabled = this.#flow.busy;
    }
    button(row, t("form.cancel"), () => {
      this.#pending = undefined;
      this.#flow.reset();
      c.redraw();
    }).disabled = this.#flow.busy;
  }
}

type Occurrence = "occurred" | "planned" | "cancelled";

/** A change asked for in the menu. */
type Asked =
  { readonly kind: "remove" } | { readonly kind: "occurrence"; readonly occurrence: Occurrence };

/**
 * One waiting at the top of the popup, with the transaction's record when it was asked for, as
 * JSON.
 */
type Pending = Asked & { readonly origin: string };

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
 * The chip of a transaction's kind in its title: an event, what a Balance's pad generated, or a
 * period of a schedule or an installment plan; none else. A transaction converted from a
 * group ledger has its chip on its shared account.
 */
function transactionKind(ledger: Hueke, tx: Transaction): CardKind | undefined {
  if (isEvent(tx)) return { text: t("event.kind"), cls: "hueke-kind-event" };
  if (isPadTransaction(tx)) return { text: "balance", cls: "hueke-kind-balance" };
  return periodKind(ledger, tx).kind;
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

/** A primary tag as a chip, which opens the tag. */
export function primaryChip(c: PageContext, el: HTMLElement, tag: string): void {
  const chip = createSpan(el, {
    cls: "hueke-chip hueke-primary-tag hueke-link",
    text: `^${tag}`,
    attr: { title: t("transaction.primaryTag") },
  });
  activatable(chip, () => {
    c.open(tagLink(keyOfPrimary(tag)));
  });
}

/** The ID of a statement's closing transaction, which opens the statement. */
function statementId(
  c: PageContext,
  el: HTMLElement,
  id: string,
  closes: NonNullable<ReturnType<typeof statementOf>>,
): void {
  activatable(createSpan(el, { cls: "hueke-link", text: `%${id}` }), () => {
    c.open(statementLink(closes.account, closes.statement));
  });
}

/**
 * The details in the order of the transaction form, only the fields with something in them: the
 * description, after the chip of its kind, and the comments under it, where the form has them; the
 * times; the status and the ID; the entities; the tags, the primary one first; the metadata; each
 * posting framed; then, in a section of their own, the source and the payment.
 */
function details(
  c: PageContext,
  form: HTMLElement,
  tx: Transaction,
  payment: Transaction | undefined,
): void {
  const { ledger } = c;
  const head = createDiv(form, { cls: "hueke-form-head" });
  const kind = transactionKind(ledger, tx);
  if (kind || (tx.description !== undefined && tx.description !== "")) {
    const title = createDiv(head, { cls: "hueke-form-title" });
    if (kind) {
      const chip = kindChip(title, kind);
      const rule = ruleOf(ledger, tx);
      if (rule)
        activatable(chip, () => {
          c.open({ tab: "planning", rule: rule.record.id });
        });
    }
    if (tx.description !== undefined && tx.description !== "")
      createSpan(title, { cls: "hueke-read-title", text: tx.description });
  }
  const comments = transactionNotes(ledger, tx);
  if (comments.length > 0)
    createDiv(head, { cls: "hueke-read-comment", text: comments.join("\n") });
  if (head.childElementCount === 0) head.remove();
  readRow(form, (field) => {
    timeInto(field(t("transaction.time")), tx.effective, ledger);
    if (tx.accounting.literal !== tx.effective.literal)
      timeInto(field(t("transaction.accounting")), tx.accounting, ledger);
  });
  readRow(form, (field) => {
    const status = createSpan(field(t("transaction.status")), { cls: "hueke-read-status" });
    statusIcon(status, statusOf(tx));
    status.append(t(`status.${statusOf(tx)}`));
    // Generated IDs (`~3`, `shared:tokyo-2025:~3`) change when records are added before them; only
    // anchors written on the record are shown. A statement's closing transaction, whose ID is its
    // period anchor, leads to the statement.
    if (!isWrittenId(tx.id)) return;
    const id = field(t("transaction.id"));
    const closes = statementOf(ledger, tx.id);
    if (closes) statementId(c, id, tx.id, closes);
    else createSpan(id, { text: `%${tx.id}` });
  });
  readRow(form, (field) => {
    if (tx.refs.length > 0) entityTexts(c, field(t("transaction.entities")), tx.refs);
  });
  readRow(form, (field) => {
    const { primaryTag } = tx;
    if (primaryTag === undefined && tx.tags.length === 0) return;
    const tags = field(t("transaction.tags"));
    if (primaryTag !== undefined) primaryChip(c, tags, primaryTag);
    tagChips(c, tags, tx.tags);
  });
  readRow(form, (field) => {
    if (Object.keys(tx.meta).length > 0)
      metadataFacts(c, inlineFacts(field(t("form.meta"))), tx.source, tx.meta);
  });

  createEl(form, "h4", { text: t("transaction.postings") });
  if (isEvent(tx)) eventMembers(c, form, tx);
  else {
    const list = createDiv(form, { cls: "hueke-postings" });
    // Where the money came from first, then where it went, as the cards list them.
    for (const p of postingOrder(ledger, tx.postings)) posting(c, list, tx, p);
  }

  const heading = createEl(form, "h4", { text: t("transaction.other") });
  const others = inlineFacts(form);
  const place = placeOf(ledger, tx.source, tx.span);
  if (place) sourceLink(c, others.fact(t("transaction.source")), place);
  if (payment) {
    const el = others.fact(t("transaction.payment"));
    timeInto(el, payment.effective, ledger);
    const paid = placeOf(ledger, payment.source, payment.span);
    if (paid) sourceLink(c, el, paid);
  }
  if (others.end()) heading.remove();
}

/**
 * A posting in the read-only form, framed: its account and amount; under them its own entities,
 * tags and time; its comments; then its price, cost, metadata and ID, one after the other; and
 * its breakdown.
 */
function posting(c: PageContext, el: HTMLElement, tx: Transaction, p: Posting): void {
  const { ledger, show } = c;
  const box = createDiv(el, { cls: "hueke-posting" });
  postingHead(c, box, tx, p);
  const line = createDiv(box, { cls: "hueke-form-row hueke-posting-line" });
  entityTexts(c, line, p.refs);
  tagChips(c, line, ownTags(tx, p));
  if (p.effective.literal !== tx.effective.literal) {
    const time = createSpan(line, { cls: "hueke-inline-fact" });
    createSpan(time, { cls: "hueke-inline-key", text: t("transaction.effective") });
    timeInto(time, p.effective, ledger);
  }
  if (line.childElementCount === 0) line.remove();
  noteBlock(box, postingNotes(ledger, p));
  const facts = inlineFacts(box);
  if (p.price) amountInto(facts.fact(t("transaction.price")), show.amount(p.price));
  if (p.cost) amountInto(facts.fact(t("transaction.cost")), show.amount(p.cost));
  // Of a payment shown with the transaction it pays, a posting is written in the payment's module;
  // one a written period takes from its rule, in the rule's.
  const own = transactionIndex(ledger).get(p.transaction) ?? tx;
  const rule = own.origin && !p.origin ? ruleOf(ledger, own) : undefined;
  metadataFacts(c, facts, rule?.record.source ?? own.source, p.meta);
  if (isWrittenId(p.id)) facts.text(t("transaction.id"), `%${p.id}`);
  facts.end();
  if (p.breakdown.length > 0) breakdown(box, p.breakdown, show, p.account);
}

/** Entities as text that opens them, by their display names: `@Alice`. */
export function entityTexts(c: PageContext, el: HTMLElement, refs: readonly Reference[]): void {
  for (const r of refs) {
    const { text, name } = referenceLabel(c.ledger, r);
    entityChip(el, {
      text: name === undefined ? text : text === "@" ? `@${name}` : `${text} ${name}`,
      title: referenceText(r),
      onOpen: () => {
        c.open(entityLink(r.entity));
      },
    });
  }
}

/** What a posting's account opens: the account there, or, on an obligation, its linked records. */
function openerOf(c: PageContext, tx: Transaction, p: Posting): () => void {
  return accountOpener(
    c,
    p.account,
    () => {
      c.open(postingLink(shownAccount(c.ledger, p.account), NO_FILTERS, p.id));
    },
    tx,
  );
}

/** A posting's account, after the dot of its type and with its marks, and its amount. */
function postingHead(c: PageContext, box: HTMLElement, tx: Transaction, p: Posting): void {
  const head = createDiv(box, { cls: "hueke-card-head" });
  const account = createDiv(head, { cls: "hueke-card-title hueke-link" });
  // A posting's state is shown only where it differs from the transaction's.
  if (statusOf(tx, p) !== statusOf(tx)) statusIcon(account, statusOf(tx, p));
  createSpan(account, {
    cls: `hueke-tree-marker hueke-type-${accountMarker(c.ledger, p.account)}`,
  });
  // Up to the obligation account: an obligation's own name is never shown.
  account.append(shownAccount(c.ledger, p.account));
  // On the shared account of a converted transaction, after it, the group ledger it came from.
  const group = groupOf(c.ledger, tx);
  if (group?.account === p.account) kindChip(account, groupChip(group.name), true);
  // On an obligation, the account and its state are one link to its linked records.
  activatable(account, openerOf(c, tx, p));
  if (obligationOf(c.ledger, p.account) !== undefined) {
    const { link } = subjectMark(c, linkedSubject(c.ledger, tx, [p]));
    // The account opens them already: the state is part of that link.
    if (link)
      linkMark(account, { ...(link.settled !== undefined && { settled: link.settled }) }, true);
  }
  amountText(head, c.show, p.amount, p.account, { tag: "div", cls: "hueke-amount" });
}

/** A posting's own tags: Core gives it its transaction's too, shown once above. */
export function ownTags(tx: Pick<Transaction, "tags">, p: Pick<Posting, "tags">): readonly Tag[] {
  const inherited = new Set(tx.tags.map(tagKey));
  return p.tags.filter((x) => !inherited.has(tagKey(x)));
}

/**
 * The breakdown lines, one a line: the name, then the total as a chip, under the posting's amount.
 * Under them, folded, they are a table: name, quantity, unit price, total. The figures are written
 * as amounts are (`figureText`). A total that is not written but follows from quantity × unit
 * price is worked out, and shown as derived. The unit price and total take the sign the posting's
 * `account` shows its amounts with, flipped for income and expense as set, and are marked
 * negative as it is. The unit price is flipped too, unlike a posting's price, which is a rate
 * whose sign the posting's amount carries: a breakdown's quantity is not money and keeps its
 * sign, so quantity × unit price still makes the total shown. With amounts hidden, they are
 * `HIDDEN`; the quantity is not money and stays.
 */
function breakdown(
  el: HTMLElement,
  lines: readonly Breakdown[],
  show: Presenter,
  account: string,
): void {
  const box = createDiv(el, { cls: "hueke-breakdown-box" });
  const list = createDiv(box, { cls: "hueke-breakdown" });
  const figure = (f: Figure | undefined): string => (f ? figureText(f, show, account) : "");
  // Marked negative as the posting's amount is, by the sign shown for the account.
  const negative = (f: Figure | undefined): string =>
    f && show.negative({ value: f.value, commodity: f.commodity ?? "" }, account)
      ? " hueke-negative"
      : "";
  for (const b of lines) {
    const row = createDiv(list, { cls: "hueke-breakdown-line" });
    createSpan(row, { cls: "hueke-breakdown-name", text: b.name });
    const sum = lineTotal(b);
    if (!sum) continue;
    const total = createSpan(row, {
      cls: `hueke-chip hueke-amount hueke-framed${negative(sum)}${sum.derived ? " hueke-derived" : ""}`,
    });
    amountInto(total, figure(sum));
    // What it comes from, quantity × unit price, where it has them; worked out, it says so.
    const from =
      b.quantity && b.unitPrice ? `${quantityText(b.quantity)} × ${figure(b.unitPrice)}` : "";
    const title = [from, sum.derived ? t("transaction.breakdown.derived") : ""]
      .filter((x) => x !== "")
      .join("\n");
    if (title !== "") total.setAttribute("title", title);
  }
  const fold = createEl(box, "details", { cls: "hueke-breakdown-fold" });
  createEl(fold, "summary", { text: t("transaction.breakdown.details") });
  const body = table(
    fold,
    [
      t("transaction.breakdown.name"),
      t("transaction.breakdown.quantity"),
      t("transaction.breakdown.unitPrice"),
      t("transaction.breakdown.total"),
    ],
    "hueke-breakdown-table",
    [1, 2, 3],
  );
  for (const b of lines) {
    const row = createEl(body, "tr");
    createEl(row, "td", { text: b.name });
    createEl(row, "td", {
      cls: "hueke-amount",
      text: b.quantity ? quantityText(b.quantity) : "",
    });
    amountInto(
      createEl(row, "td", { cls: `hueke-amount${negative(b.unitPrice)}` }),
      figure(b.unitPrice),
    );
    const sum = lineTotal(b);
    const derived = sum?.derived === true;
    const total = createEl(row, "td", {
      cls: `hueke-amount${negative(sum)}${derived ? " hueke-derived" : ""}`,
    });
    amountInto(total, figure(sum));
    if (derived) total.setAttribute("title", t("transaction.breakdown.derived"));
  }
}

/**
 * Tag chips that open the tag: a plain tag's query; a payment's statement; another scope's linked
 * records, by anchor, except `system`'s.
 */
export function tagChips(c: PageContext, el: HTMLElement, tags: readonly Tag[]): void {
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
    activatable(chip, () => {
      if (paid) c.open(statementLink(paid.account, paid.statement));
      // A group ledger's `#shared:<name>` groups records as a plain tag does.
      else if (primaryOfKey(key) !== undefined) c.open(tagLink(key));
      else c.popup({ kind: "linked", subject: { obligations: [], anchors: [anchorOfKey(key)] } });
    });
  }
}
