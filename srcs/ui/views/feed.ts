// Cards for what a tab lists: a transaction with all its postings, one posting with its
// transaction's description, or a Balance assertion with the transaction its pad generated; and a
// feed of transactions and postings on one timeline, newest days first, the older ones drawn as
// it scrolls.

import {
  type Amount,
  type Hueke,
  type Posting,
  type Reference,
  type Tag,
  type Transaction,
} from "@hueke/hueke";
import { t } from "../../i18n";
import { todayIn } from "../../ledger/calendar";
import { exactOf } from "../../ledger/display";
import {
  balanceLink,
  balanceRecordsLink,
  calendarLink,
  entityLink,
  postingLink,
  tagLink,
} from "../host";
import {
  assertionDifference,
  assertionFailed,
  balanceIndex,
  isPadTransaction,
  type Assertion,
} from "../../ledger/assertions";
import {
  anchorsByTransaction,
  isLinked,
  linkedSubject,
  withoutPair,
  type LinkedSubject,
} from "../../ledger/linked";
import { obligationSettled } from "../../ledger/obligations";
import { groupOf, shownTransaction, withPayment } from "../../ledger/groups";
import { daysCovered, definedAnchor, isEvent, membersOf } from "../../ledger/events";
import { keyOfPrimary, primaryOfKey, tagKey, tagText } from "../../ledger/tags";
import { hasPrimaryTag, NO_FILTERS, type Filters } from "../../ledger/filters";
import type { PostingRow } from "../../ledger/rows";
import { statusOf, type StatusKind } from "../../ledger/status";
import {
  postingCardNotes,
  postingReferences,
  referenceLabel,
  referenceText,
  transactionNotes,
} from "../../ledger/notes";
import {
  byDate,
  newestFirst,
  timeOf,
  timeZones,
  zonesOf,
  type FeedItem,
  type Time,
} from "../../ledger/timeline";
import { paidIn, type AnyRule, type UnwrittenPeriod } from "../../ledger/period-list";
import { isPosted, ruleOf, type Rule } from "../../ledger/periods";
import { obligationOf, shownAccount } from "../../ledger/navigation";
import {
  arrow,
  headline,
  keepsAmount,
  otherSide,
  postingOrder,
  type Headline,
} from "../../ledger/sides";
import { metaFields } from "../../ledger/account";
import { metadataName } from "../../ledger/metadata";
import { accountMarker } from "../../ledger/tree";
import type { Order, PageContext } from "./context";
import { amountTone, tonedText, type Tone } from "./figures";
import {
  card,
  dayMarker,
  lazyDays,
  timeline,
  withPrice,
  type CardEntity,
  type CardKind,
  type CardLine,
  type Figure,
  type LinkMark,
  type LazyDays,
} from "./timeline";

/** The most posting lines a transaction card draws; beyond them, one line fewer and a count. */
const MAX_LINES = 4;

/**
 * A transaction as a card: its entities, its headline amount (`headline`), then each posting's
 * account with the dot of its type, as in the account trees, and its cost and price as written
 * beside it (left out in an arrow where the line has no amount); under it, its breakdown's names
 * and the entities the posting itself names. The postings go where the money came from first
 * (`postingOrder`), drawn as an arrow (`arrowLines`), and beyond `MAX_LINES` the rest are counted.
 * An obligation is shown as its obligation account. Its state is shown only when planned or
 * cancelled. Its primary tag is a chip, and its plain tags are on the last row. A posting on an
 * obligation has the obligation's mark after its account; a transaction with none, linked by tags
 * of other scopes, has the mark "Linked records" on its top line. Marks within `current`, whose
 * linked records are shown, do not open them again. An event, with no postings, is an event card.
 * On a transaction converted from a group ledger, its shared account has the chip "Shared"; an
 * actual payment and the transaction it pays are one card. Its time is `at`, the time a timeline
 * dates it by on its axis, else its effective time. With `unwritten`, it is what is planned for a
 * period of a rule nothing is written for: its chip is dashed, one overdue says so and is not
 * faint, its amount is what the period comes to (`periodFigure`), and it opens what `unwritten`
 * says, as it is no transaction of the ledger. Returns the card's item on the timeline.
 */
export function transactionCard(
  c: PageContext,
  line: HTMLElement,
  written: Transaction,
  current?: LinkedSubject,
  at?: Time,
  unwritten?: Pick<UnwrittenPeriod, "rule" | "overdue" | "posts"> & { readonly onOpen: () => void },
): HTMLElement {
  // An actual payment and its converted transaction are one card, with the postings of both.
  const tx = withPayment(c.ledger, shownTransaction(c.ledger, written));
  if (isEvent(tx))
    return eventCard(c, line, tx, { ...(current && { current }), ...(at && { at }) });
  const { ledger } = c;
  // The time the timeline dates it by, on its axis; its effective time elsewhere. Over several
  // days, its days, as a day's list of all-day transactions cannot tell them.
  const shownAt = at ?? tx.effective;
  const time = spanText(shownAt);
  const zone = timeZones(ledger, shownAt)[0];
  const whole = withoutPair(ledger, tx, linkedSubject(ledger, tx));
  const top = headline(ledger, tx.postings);
  const figure = unwritten ? periodFigure(c, unwritten.rule.kind, tx) : figureOf(c, top);
  return card(line, {
    ...statusMark(tx),
    ...(unwritten
      ? { kind: periodChip(unwritten.rule.kind, tx.id, true) }
      : periodKind(ledger, tx)),
    ...(unwritten?.overdue && { due: { text: t("period.overdue"), overdue: true } }),
    ...(unwritten?.posts && { due: { text: t("period.posted"), overdue: false } }),
    ...(time !== undefined && { time }),
    ...(zone !== undefined && { zone }),
    ...primaryChip(tx),
    ...(whole.obligations.length === 0 && subjectMark(c, whole, current)),
    title: transactionTitle(ledger, tx),
    cls: unwritten?.overdue ? "" : occurrenceClass(tx),
    note: transactionNotes(ledger, tx).join(" · "),
    entities: entityChips(c, tx.refs),
    ...(figure && { figure, total: true as const }),
    ...postingLines(c, tx, top, current),
    tags: tagChips(c, tx.tags),
    onOpen:
      unwritten?.onOpen ??
      (() => {
        c.popup({ kind: "transaction", id: tx.id });
      }),
  });
}

/** A transaction's headline amount (`headline`) as its card shows it; none without amounts. */
export const headlineFigure = (c: PageContext, written: Transaction): Figure | undefined =>
  figureOf(
    c,
    headline(c.ledger, withPayment(c.ledger, shownTransaction(c.ledger, written)).postings),
  );

/** What a period comes to: a schedule's as its card shows it, a plan's what is paid in all. */
export const periodFigure = (
  c: PageContext,
  kind: AnyRule["kind"],
  says: Transaction,
): Figure | undefined =>
  kind === "installment"
    ? {
        text: paidIn(says)
          .map((x) => c.show.amount(x))
          .join("\n"),
        negative: false,
      }
    : headlineFigure(c, says);

function figureOf(c: PageContext, top: Headline): Figure | undefined {
  const [first] = top.amounts;
  if (!first) return undefined;
  const written = (x: Amount): { readonly text: string; readonly tone: Tone } => {
    const tone = amountTone(c, x, top.account, top.signed);
    return { text: tonedText(tone, c.show.amount(x, top.account)), tone };
  };
  return {
    text: top.amounts.map((x) => written(x).text).join("\n"),
    negative: c.show.negative(first, top.account),
    tone: headlineTone(c, top.amounts, top.account, top.signed),
    // In several commodities, each line in the color of its own sign.
    ...(top.amounts.length > 1 && {
      parts: top.amounts.map((x) => ({
        ...written(x),
        negative: c.show.negative(x, top.account),
      })),
    }),
    ...(top.given && {
      lead: `${top.given.map((x) => c.show.amount(x)).join(", ")} →`,
    }),
    colorBlind: c.host.settings().colorBlind,
  };
}

/** A headline's color: its amounts' when they agree, neutral when some go up and some down. */
function headlineTone(
  c: PageContext,
  amounts: readonly Amount[],
  account: string | undefined,
  signed: boolean,
): Tone {
  const tones = new Set(amounts.map((a) => amountTone(c, a, account, signed)));
  tones.delete("neutral");
  const [only] = tones;
  return tones.size === 1 && only !== undefined ? only : "neutral";
}

/**
 * A transaction's postings as a card's lines, where the money came from first (`postingOrder`):
 * each account with the dot of its type, its cost and price, its breakdown's names and the
 * entities the posting itself names; drawn as an arrow (`arrowLines`) unless a side is empty,
 * and beyond `MAX_LINES` the rest counted. Each account opens its account's tab,
 * scrolled to the posting; on an obligation, its linked records, unless they are within `current`,
 * which is shown.
 */
function postingLines(
  c: PageContext,
  tx: Transaction,
  top: Headline,
  current?: LinkedSubject,
): { lines: CardLine[]; more?: number } {
  const { ledger, show } = c;
  const postings = postingOrder(ledger, tx.postings);
  const group = groupOf(ledger, tx);
  const lines = postings.map((p): CardLine => ({
    text: shownAccount(ledger, p.account),
    ...(group?.account === p.account && { kind: groupChip(group.name) }),
    chips: p.breakdown.map((x) => x.name),
    // The transaction's own entities are on the card already.
    entities: entityChips(c, p.refs),
    marker: accountMarker(ledger, p.account),
    // On an obligation, its linked records, as a posting's account chip opens.
    ...openOption(
      accountOpener(
        c,
        p.account,
        () => {
          c.open(postingLink(shownAccount(ledger, p.account), NO_FILTERS, p.id));
        },
        tx,
        current,
      ),
    ),
    ...(obligationOf(ledger, p.account) !== undefined &&
      subjectMark(c, linkedSubject(ledger, tx, [p]), current)),
    ...withPrice(p, show, group !== undefined),
    figure: {
      text: show.amount(p.amount, p.account),
      negative: show.negative(p.amount, p.account),
      ...exactOf(show, p.amount, p.account),
    },
  }));
  const shown = arrowLines(postings, lines, top) ?? lines;
  // Many postings: the first ones, and how many more; the transaction's details list them all.
  const cut = shown.length > MAX_LINES ? shown.slice(0, MAX_LINES - 1) : shown;
  const more = shown.length - cut.length;
  return { lines: cut, ...(more > 0 && { more }) };
}

/** The chip on the shared account of a transaction converted from a group ledger: "Shared". */
export const groupChip = (name: string): CardKind => ({
  text: t("accountInfo.type.shared"),
  cls: "hueke-kind-group",
  title: t("group.kind", { name }),
});

/** A line's `onOpen`, when there is one. */
function openOption(open: (() => void) | undefined): { onOpen?: () => void } {
  return open ? { onOpen: open } : {};
}

/**
 * The days a time covers, as a card's top line: `first – last · N days`; on one day, its time of
 * day, if any.
 */
function spanText(time: Time): string | undefined {
  const { localDate: first, localEnd: last } = time;
  if (first === last) return timeOf(time.literal);
  return `${t("timeline.span", { first, last })} · ${t("event.days", { count: daysCovered(first, last) })}`;
}

/**
 * An event, a transaction with no postings, as a card: the event chip in place of the state, its
 * days, its title and comments, its entities and its tags. When it defines an anchor that records
 * carry, its members, the card shows what they spent, the transactions whose primary tag it is
 * when there are such, else what carries the tag, and how many they all are, and opens the query
 * tab on the tag; otherwise, or with `details`, where that tab shows it already, it opens the
 * transaction's details. Its primary tag is a chip.
 */
export function eventCard(
  c: PageContext,
  line: HTMLElement,
  tx: Transaction,
  o: {
    readonly details?: true;
    readonly current?: LinkedSubject;
    /** The time the timeline dates it by; its effective time by default. */
    readonly at?: Time;
  } = {},
): HTMLElement {
  const { ledger, show } = c;
  const anchor = definedAnchor(tx);
  // An event's anchor groups as a primary tag of its name: `tag:trip`, or `shared:trip`.
  const key = anchor === undefined ? undefined : keyOfPrimary(anchor);
  const members = key === undefined ? undefined : membersOf(ledger, key);
  // The primary tag is what a project's totals go by; without such members, the tagged ones.
  const kind = members && members.primary.count > 0 ? members.primary : members?.tagged;
  const spent = kind?.totals.find((x) => x.type === "expense");
  const [first] = spent?.amounts ?? [];
  const shownAt = o.at ?? tx.effective;
  const when = spanText(shownAt);
  const zone = timeZones(ledger, shownAt)[0];
  const whole = linkedSubject(ledger, tx);
  return card(line, {
    kind: { text: t("event.kind"), cls: "hueke-kind-event" },
    ...(when !== undefined && { time: when }),
    ...(zone !== undefined && { zone }),
    ...primaryChip(tx),
    ...subjectMark(c, whole, o.current),
    title: transactionTitle(ledger, tx),
    cls: `hueke-event ${occurrenceClass(tx)}`,
    note: transactionNotes(ledger, tx).join(" · "),
    entities: entityChips(c, tx.refs),
    tags: tagChips(c, tx.tags),
    ...(spent &&
      first && {
        figure: {
          text: spent.amounts.map((x) => show.amount(x, spent.account)).join("\n"),
          negative: show.negative(first, spent.account),
          ...(spent.amounts.length > 1 && {
            parts: spent.amounts.map((x) => ({
              text: show.amount(x, spent.account),
              negative: show.negative(x, spent.account),
            })),
          }),
        },
      }),
    lines: [],
    ...(members !== undefined &&
      members.count > 0 && { footer: t("event.members", { count: members.count }) }),
    onOpen: () => {
      if (key !== undefined && members !== undefined && members.count > 0 && o.details !== true)
        c.open(tagLink(key));
      else c.popup({ kind: "transaction", id: tx.id });
    },
  });
}

/**
 * Postings as an arrow (`arrow`): where the money came from, then where it went indented after
 * `→`, each line with its breakdown, entities, state and mark. A line has its amount, and its
 * cost and price, only on a side with several postings, or, with postings in more than one
 * commodity, when the headline `top` does not show its commodity (`keepsAmount`): a purchase
 * priced in JPY and paid in TWD is `Assets:Card → Expenses:Gift 8,063 JPY`. Two postings with
 * nothing but entities on their lines are one line, `Assets:Cash → Expenses:Food`, with the
 * entities of both under it. `lines` are those of `postings`, in their order. Undefined when a
 * side is empty.
 */
function arrowLines(
  postings: readonly Posting[],
  lines: readonly CardLine[],
  top: Headline,
): CardLine[] | undefined {
  const sides = arrow(postings);
  if (!sides) return undefined;
  const lineOf = (p: Posting): CardLine | undefined => lines[postings.indexOf(p)];
  const exchange = new Set(postings.map((p) => p.amount.commodity)).size > 1;
  // In an exchange, a posting in a commodity the headline does not show.
  const kept = (p: Posting): boolean => exchange && keepsAmount(p, top);
  const [onePosting] = sides.from;
  const [otherPosting] = sides.to;
  const one = onePosting && lineOf(onePosting);
  const other = otherPosting && lineOf(otherPosting);
  const plain = (l: CardLine): boolean =>
    (l.chips ?? []).length === 0 && l.status === undefined && l.link === undefined;
  if (
    sides.from.length === 1 &&
    sides.to.length === 1 &&
    one &&
    other &&
    plain(one) &&
    plain(other)
  ) {
    const bare = (
      l: CardLine,
    ): { text: string; marker?: string; kind?: CardKind; onOpen?: () => void } => ({
      text: l.text,
      ...(l.marker !== undefined && { marker: l.marker }),
      ...(l.kind !== undefined && { kind: l.kind }),
      ...(l.onOpen !== undefined && { onOpen: l.onOpen }),
    });
    const entities = [...(one.entities ?? []), ...(other.entities ?? [])];
    const oneFigure = kept(onePosting) ? one.figure : undefined;
    const otherFigure = kept(otherPosting) ? other.figure : undefined;
    return [
      {
        ...bare(one),
        ...(entities.length > 0 && { entities }),
        ...(oneFigure !== undefined && { figure: oneFigure }),
        pair: {
          ...bare(other),
          ...((oneFigure !== undefined || otherFigure !== undefined) && {
            exchange: true as const,
          }),
          ...(otherFigure !== undefined && { figure: otherFigure }),
        },
      },
    ];
  }
  // Without its amount, a line has no cost and price either.
  const line = (p: Posting, several: boolean): CardLine[] => {
    const l = lineOf(p);
    if (!l) return [];
    if (several || kept(p)) return [l];
    const rest: { -readonly [K in keyof CardLine]?: CardLine[K] } = { ...l };
    delete rest.figure;
    delete rest.price;
    return [rest as CardLine];
  };
  return [
    ...sides.from.flatMap((p) => line(p, sides.from.length > 1)),
    ...sides.to.flatMap((p) =>
      line(p, sides.to.length > 1).map((l) => ({ ...l, to: true as const })),
    ),
  ];
}

/**
 * The mark of what `s` is linked to: on an obligation, whether it is settled (the first one's,
 * when several); else, linked by tags, "Linked records"; none when nothing links it. It opens the
 * linked records, unless they are all within `current`, which is shown.
 */
export function subjectMark(
  c: PageContext,
  s: LinkedSubject,
  current?: LinkedSubject,
): { link?: LinkMark } {
  if (!isLinked(s)) return {};
  const [obligation] = s.obligations;
  return {
    link: {
      ...(obligation !== undefined && {
        settled: obligationSettled(c.ledger).get(obligation) ?? false,
      }),
      ...(!within(s, current) && {
        onOpen: () => {
          c.popup({ kind: "linked", subject: s });
        },
      }),
    },
  };
}

/** Whether all of `s` is in `current`. */
function within(s: LinkedSubject, current: LinkedSubject | undefined): boolean {
  return (
    current !== undefined &&
    s.obligations.every((x) => current.obligations.includes(x)) &&
    s.anchors.every((x) => current.anchors.includes(x))
  );
}

/**
 * What a posting's account opens: on an obligation, its linked records, with those of the
 * transaction `tx` when given, never its obligation account; else `other`. Undefined, so the
 * account is no link, when they are within `current`, which is shown.
 */
export function accountOpener(
  c: PageContext,
  account: string,
  other: () => void,
  tx?: Transaction,
): () => void;
export function accountOpener(
  c: PageContext,
  account: string,
  other: () => void,
  tx: Transaction | undefined,
  current: LinkedSubject | undefined,
): (() => void) | undefined;
export function accountOpener(
  c: PageContext,
  account: string,
  other: () => void,
  tx?: Transaction,
  current?: LinkedSubject,
): (() => void) | undefined {
  const obligation = obligationOf(c.ledger, account);
  if (obligation === undefined) return other;
  const subject: LinkedSubject = {
    obligations: [obligation],
    anchors: tx ? (anchorsByTransaction(c.ledger).get(tx.id) ?? []) : [],
  };
  if (within(subject, current)) return undefined;
  return () => {
    c.popup({ kind: "linked", subject });
  };
}

/** A card's state, only when planned or cancelled: cleared or not is for reconciling. */
const statusMark = (tx: Transaction, p?: Posting): { status?: StatusKind } =>
  tx.occurrence === "occurred" ? {} : { status: statusOf(tx, p) };

/** The chip of a period of a schedule or an installment plan, by its ID; `dashed` when nothing is written. */
export const periodChip = (kind: Rule["kind"], id: string, dashed: boolean): CardKind => ({
  text: t(`period.${kind}`),
  cls: `hueke-kind-period is-${kind}${dashed ? " is-posted" : ""}`,
  title: `%${id}`,
});

/** That chip on a transaction of one, dashed while Core posts it by itself. */
export function periodKind(ledger: Hueke, tx: Transaction): { kind?: CardKind } {
  const rule = ruleOf(ledger, tx);
  return rule ? { kind: periodChip(rule.kind, tx.id, isPosted(tx)) } : {};
}

/**
 * The chips of a record's plain tags, a group ledger's among them, which group records; each opens
 * the query tab on its tag. Tags of other scopes link records, which the card's link mark says.
 */
function tagChips(c: PageContext, tags: readonly Tag[]): CardEntity[] {
  return tags.flatMap((x) => {
    const key = tagKey(x);
    if (primaryOfKey(key) === undefined) return [];
    const open = (): void => {
      c.open(tagLink(key));
    };
    return [{ text: tagText(x), onOpen: open }];
  });
}

/** The chips of the entities a record names; each opens the query tab on its entity. */
export function entityChips(c: PageContext, refs: readonly Reference[]): CardEntity[] {
  return refs.map((r) => ({
    ...referenceLabel(c.ledger, r),
    title: referenceText(r),
    onOpen: () => {
      c.open(entityLink(r.entity));
    },
  }));
}

/**
 * A card's primary tag chip, `^travel`, when the transaction has one: always on a transaction's
 * card, on a posting's only when the view marks the tag.
 */
function primaryChip(tx: Transaction): { primaryTag?: string } {
  return tx.primaryTag === undefined ? {} : { primaryTag: `^${tx.primaryTag}` };
}

/**
 * A transaction's description; one generated for a pad, which has none, is named as such. Without
 * one, its first entity: the display name, or the `@id` without one. "" when there is neither.
 */
export function transactionTitle(ledger: Hueke, tx: Transaction): string {
  if (tx.description !== undefined && tx.description !== "") return tx.description;
  if (isPadTransaction(tx)) return t("assertion.generated");
  const [r] = tx.refs;
  if (r === undefined) return "";
  return referenceLabel(ledger, r).name ?? `@${r.entity}`;
}

interface AssertionCardOptions {
  /** The conditions the asserted account's tab opens with. */
  readonly filters?: Filters;
  /** Where its account's Balance records are shown already: the card opens its details. */
  readonly details?: true;
}

/**
 * A Balance assertion as a card in a transaction's form: whether it holds, its kind, its entity;
 * the asserted amount as the balance, where a posting's card has its running balance, and its
 * difference (`assertionDifference`) where a transaction's has its headline amount; what Core
 * reported on it; then its postings as a transaction's card lists them, each account opening it
 * on its account's timeline: those its pad generated, else the asserted account alone, which
 * opens the asserted account's tab scrolled to this Balance. The card opens all the Balances of its
 * account, scrolled to it; with `details`, the transaction its pad generated, or without one, the
 * Balance's own details. Its item
 * has the Balance's place in the ledger's Balances as `data-balance`, for a link to scroll to it.
 * On an obligation, they are those of its obligation account.
 */
export function assertionCard(
  c: PageContext,
  line: HTMLElement,
  a: Assertion,
  o: AssertionCardOptions = {},
): void {
  const { show, ledger } = c;
  const { balance: b, padding } = a;
  const index = balanceIndex(ledger).get(b) ?? -1;
  const failed = assertionFailed(ledger, a);
  const entity = b.entity;
  const account = shownAccount(ledger, b.account);
  const difference = assertionDifference(ledger, a);
  const toBalance = (): void => {
    c.open(balanceLink(account, o.filters ?? NO_FILTERS, index));
  };
  const item = card(line, {
    kind: {
      text: "balance",
      cls: `hueke-kind-balance${failed ? " is-failed" : ""}`,
      title: t(failed ? "assertion.failed" : "assertion.holds"),
    },
    title: t(b.mode === "pad" ? "assertion.pad" : "assertion.hard"),
    cls: `hueke-assertion${failed ? " is-failed" : ""}`,
    figure: {
      text: show.amount(difference, b.account),
      negative: show.negative(difference, b.account),
      ...exactOf(show, difference, b.account),
    },
    running: {
      text: show.amount(b.amount, b.account),
      negative: show.negative(b.amount, b.account),
      ...exactOf(show, b.amount, b.account),
    },
    note: a.diagnostics.map((d) => d.message).join(" · "),
    ...(entity !== undefined && {
      entities: [
        {
          ...referenceLabel(ledger, { role: "person", entity }),
          title: `@${entity}`,
          onOpen: () => {
            c.open(entityLink(entity));
          },
        },
      ],
    }),
    tags: padding ? [{ text: "#system:balance" }] : [],
    ...(padding
      ? // With a pad price in another commodity the pad is an exchange; the asserted account's
        // commodity is the difference on top, so only the price's keeps its amount.
        postingLines(c, padding, headline(c.ledger, padding.postings))
      : {
          lines: [
            {
              text: account,
              marker: accountMarker(ledger, b.account),
              // On an obligation, its linked records.
              onOpen: accountOpener(c, b.account, toBalance),
            },
          ],
        }),
    onOpen: () => {
      if (o.details)
        c.popup(padding ? { kind: "transaction", id: padding.id } : { kind: "balance", index });
      // The records are up to a date, today unless the Balance is still to come.
      else
        c.open(
          a.date > todayIn(ledger)
            ? balanceRecordsLink(account, index, a.date)
            : balanceRecordsLink(account, index),
        );
    },
  });
  item.dataset.balance = String(index);
}

/**
 * The breakdown names of a posting's transaction's other postings, each with that posting's
 * account; a name on one account once.
 */
function borrowedNames(c: PageContext, r: PostingRow): { text: string; title: string }[] {
  const seen = new Set<string>();
  return postingOrder(c.ledger, r.transaction.postings)
    .filter((p) => p.id !== r.posting.id)
    .flatMap((p) => {
      const title = shownAccount(c.ledger, p.account);
      return p.breakdown.map((x) => ({ text: x.name, title }));
    })
    .filter((x) => {
      const key = JSON.stringify([x.text, x.title]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

interface PostingCardOptions {
  /** The posting's account as a chip, such as one that opens it; none leaves the chip out. */
  readonly account?: CardEntity;
  /** The running balance after the posting. */
  readonly running?: Amount;
  /** Tags whose primary tag on the posting's transaction is shown as a chip. */
  readonly marked?: readonly string[];
  /** The linked records the timeline is, whose marks do not open them again. */
  readonly current?: LinkedSubject;
  /** Metadata keys whose values the card shows, such as the account's `view_meta`. */
  readonly metaKeys?: readonly string[];
}

/**
 * A posting as a card: its transaction's description, the entities it names, its account as a
 * chip, its breakdown's names, the other side (`otherLine`), its plain tags, and its amount, with
 * the running balance when there is one. A posting with no breakdown of its own, such as the cash
 * side of a lunch, shows the names of its transaction's other postings, faint, each with its
 * account as the tooltip.
 */
export function postingCard(
  c: PageContext,
  line: HTMLElement,
  r: PostingRow,
  o: PostingCardOptions,
): void {
  const { show } = c;
  const account = r.posting.account;
  const time = timeOf(r.date);
  const [zone] = zonesOf(r.date, c.ledger.settings.timezone);
  const tone = amountTone(c, r.posting.amount, account, true);
  const item = card(line, {
    ...statusMark(r.transaction, r.posting),
    ...periodKind(c.ledger, r.transaction),
    ...(time !== undefined && { time }),
    ...(zone !== undefined && { zone }),
    ...(hasPrimaryTag(r.transaction, o.marked ?? []) && primaryChip(r.transaction)),
    ...subjectMark(
      c,
      withoutPair(c.ledger, r.transaction, linkedSubject(c.ledger, r.transaction, [r.posting])),
      o.current,
    ),
    title: transactionTitle(c.ledger, r.transaction),
    fields: metaFields(r.transaction, r.posting, o.metaKeys ?? []).map((f) => ({
      ...f,
      name: metadataName(c.ledger, r.transaction.source, f.key),
    })),
    note: postingCardNotes(c.ledger, r.transaction, r.posting).join(" · "),
    ...withPrice(r.posting, c.show, groupOf(c.ledger, r.transaction) !== undefined),
    entities: entityChips(c, postingReferences(r.transaction, r.posting)),
    accounts: o.account ? [o.account] : [],
    // On an obligation, the account chip opens the linked records, as the mark does.
    ...(o.account?.onOpen &&
      obligationOf(c.ledger, account) !== undefined && { joined: true as const }),
    chips: r.posting.breakdown.map((x) => x.name),
    ...(r.posting.breakdown.length === 0 && {
      borrowed: borrowedNames(c, r),
    }),
    lines: otherLine(c, r, o.current),
    tags: tagChips(c, r.posting.tags),
    // Up or down as the account shows it, in the heatmap's colors, up with a plus sign.
    figure: {
      text: tonedText(tone, show.amount(r.posting.amount, account)),
      negative: show.negative(r.posting.amount, account),
      ...exactOf(show, r.posting.amount, account),
      tone,
      colorBlind: c.host.settings().colorBlind,
    },
    ...(o.running && {
      running: {
        text: show.amount(o.running, account),
        negative: show.negative(o.running, account),
        ...exactOf(show, o.running, account),
      },
    }),
    onOpen: () => {
      c.popup({ kind: "transaction", id: r.transaction.id });
    },
  });
  // A link to the posting scrolls to its card.
  item.dataset.posting = r.posting.id;
}

/**
 * The other side of a posting as a card's line: the account its money went to, `→`, or came from,
 * `←`, the first of them, with how many more there are; none when all are on its side.
 */
function otherLine(c: PageContext, r: PostingRow, current?: LinkedSubject): CardLine[] {
  const { ledger } = c;
  // An actual payment and its converted transaction are one, with the postings of both.
  const tx = withPayment(ledger, shownTransaction(ledger, r.transaction));
  const { to, postings } = otherSide(ledger, tx.postings, r.posting);
  const [first] = postings;
  if (!first) return [];
  const text = shownAccount(ledger, first.account);
  return [
    {
      text,
      marker: accountMarker(ledger, first.account),
      other: { arrow: to ? "→" : "←", more: postings.length - 1 },
      ...openOption(
        accountOpener(
          c,
          first.account,
          () => {
            c.open(postingLink(text, NO_FILTERS, first.id));
          },
          tx,
          current,
        ),
      ),
    },
  ];
}

/** The days of an event: a day before or after them is noted on its marker. */
export interface Period {
  readonly first: string;
  readonly last: string;
}

/**
 * Transactions and postings on one timeline, newest days first, or oldest first with `asc`; within
 * a day in their order. A transaction's card shows its primary tag; a posting's only when it is one
 * of the tags `marked`. On the linked records `current`, its marks do not open them again;
 * `running` gives the balance after a posting shown alone, such as on an obligation. With `period`,
 * the markers of days before or after it say so.
 */
export function feedTimeline(
  c: PageContext,
  el: HTMLElement,
  items: readonly FeedItem[],
  openAccount: (account: string) => void,
  lazy: LazyDays,
  order: Order = "desc",
  o: {
    readonly marked?: readonly string[];
    readonly current?: LinkedSubject;
    readonly running?: ReadonlyMap<Posting, Amount>;
    readonly period?: Period;
  } = {},
): void {
  const marked = o.marked ?? [];
  const { current, period } = o;
  const note = (date: string): string | undefined =>
    period === undefined
      ? undefined
      : date < period.first
        ? t("event.before")
        : date > period.last
          ? t("event.after")
          : undefined;
  const line = timeline(el);
  lazyDays(
    line,
    order === "desc" ? newestFirst(byDate(items)) : byDate(items),
    (day) => {
      dayMarker(line, day.date, note(day.date), (d) => {
        c.open(calendarLink(d));
      });
      for (const x of day.items)
        if (x.kind === "transaction") transactionCard(c, line, x.transaction, current, x.time);
        else {
          const running = o.running?.get(x.row.posting);
          const open = accountOpener(
            c,
            x.row.posting.account,
            () => {
              openAccount(shownAccount(c.ledger, x.row.posting.account));
            },
            x.row.transaction,
            current,
          );
          postingCard(c, line, x.row, {
            marked,
            ...(current && { current }),
            ...(running && { running }),
            account: {
              text: shownAccount(c.ledger, x.row.posting.account),
              ...(open && { onOpen: open }),
            },
          });
        }
    },
    lazy,
  );
}

/** How many transactions and postings a feed has. */
export function feedCounts(items: readonly FeedItem[]): {
  readonly transactions: number;
  readonly postings: number;
} {
  const transactions = items.filter((x) => x.kind === "transaction").length;
  return { transactions, postings: items.length - transactions };
}

/** The class of a planned or cancelled transaction's card and calendar entry. */
export function occurrenceClass(tx: Transaction): string {
  return tx.occurrence === "occurred" ? "" : `hueke-${tx.occurrence}`;
}
