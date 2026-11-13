// The query tab: what happened under a set of conditions, where an account, an entity, a tag and a
// breakdown name are all conditions, to combine freely. The pinned title is what the query is
// about: the one entity, tag or breakdown name, or the commodities exchanged. One account on its
// own, with its breadcrumb and reconciliation, is the account tab's.
//
// The query lists what it finds, without totals by account: the entity's declaration or the
// tag's anchor for one entity or tag, or the summary of the event that defines it, and for a
// primary tag its members' income and expense by category as donuts; then a timeline, noting the
// days outside the event's: under accounts, the postings that match; with no account,
// transactions that carry the entities and tags chosen themselves as one card, and the other
// postings that match as cards of their own. With a breakdown condition the timeline lists
// breakdown lines.

import type { Hueke } from "@hueke/hueke";
import { t } from "../../../i18n";
import { entityList } from "../../../ledger/entities";
import { hasConditions, lines, list, queryFeed, type Condition } from "../../../ledger/filters";
import { savedObject } from "../../../ledger/saved";
import { keyOfTag, textOfKey } from "../../../ledger/tags";
import { createDiv, createEl, createSpan } from "../../dom";
import { accountLink } from "../../host";
import { breakdownLines } from "./breakdown";
import { entityFacts } from "./entity";
import { feedCounts, feedTimeline } from "../feed";
import {
  TimelineState,
  type HeaderSlots,
  type PageContext,
  type PageTab,
  type TimelineSaved,
} from "../page";
import { tagAnchor, tagDonuts } from "./tag";
import { commoditiesText } from "../conditions";

const CONDITIONS: readonly Condition[] = [
  "accounts",
  "commodity",
  "involves",
  "time",
  "axis",
  "who",
  "tag",
  "breakdown",
  "all",
  "names",
];
/**
 * The conditions, newest first by default, and the days drawn; and the commodity a primary tag's
 * donuts were switched to, left out until they are.
 */
interface QueryState extends TimelineSaved {
  readonly commodity?: string;
}

export class QueryTab implements PageTab<QueryState> {
  readonly #timeline = new TimelineState(CONDITIONS);
  readonly conditions = this.#timeline.conditions;
  readonly order = this.#timeline.order;
  /** The commodity a primary tag's donuts were switched to; ignored while its members lack it. */
  #commodity: string | undefined;

  parse(state: unknown): QueryState {
    const s = savedObject(state);
    return {
      ...this.#timeline.parse(s),
      ...(typeof s.commodity === "string" && s.commodity !== "" && { commodity: s.commodity }),
    };
  }

  save(): QueryState {
    return {
      ...this.#timeline.save(),
      ...(this.#commodity !== undefined && { commodity: this.#commodity }),
    };
  }

  restore(state: QueryState): void {
    this.#timeline.restore(state);
    this.#commodity = state.commodity;
  }

  /** The subject as the pinned title: one entity, tag or breakdown name, or an exchange. */
  header(c: PageContext, slots: HeaderSlots): void {
    const f = this.#timeline.filters;
    const who = list(f.who);
    const tags = list(f.tag).map(keyOfTag);
    const names = lines(f.breakdown);
    if (who.length === 1) entityTitle(c.ledger, slots.title, who[0] ?? "");
    else if (tags.length === 1) subjectTitle(slots.title, textOfKey(tags[0] ?? ""));
    else if (names.length === 1) subjectTitle(slots.title, names[0] ?? "");
    // Every one of several commodities in a transaction: their exchanges.
    else if (f.involves && list(f.commodity).length > 1)
      subjectTitle(slots.title, commoditiesText(f));
  }

  render(c: PageContext, el: HTMLElement): void {
    const f = this.#timeline.filters;
    if (!hasConditions(f)) {
      createDiv(el, { cls: "hueke-empty", text: t("query.empty") });
      return;
    }
    const { lazy } = this.#timeline;
    const order = this.order.get();
    if (lines(f.breakdown).length > 0) {
      breakdownLines(c, el, f, order, lazy);
      return;
    }
    const who = list(f.who);
    const tags = list(f.tag).map(keyOfTag);
    if (who.length === 1) entityFacts(c, el, who[0] ?? "");
    const period = tags.length === 1 ? tagAnchor(c, el, tags[0] ?? "") : undefined;
    if (tags.length === 1)
      tagDonuts(c, el, tags[0] ?? "", f, this.#commodity, (x) => {
        this.#commodity = x;
        c.redraw();
      });
    // With no account, a transaction that carries the entities and tags chosen itself is one
    // card; under accounts, every posting is a card of its own.
    const items = queryFeed(c.ledger, f);
    if (items.length === 0) {
      createDiv(el, { cls: "hueke-empty", text: t("empty.postings") });
      return;
    }
    const section = createDiv(el, { cls: "hueke-section" });
    createEl(section, "h4", { text: t("feed.count", feedCounts(items)) });
    feedTimeline(
      c,
      section,
      items,
      (account) => {
        c.open(accountLink(account, f));
      },
      lazy,
      order,
      { marked: tags, ...(period && { period }) },
    );
  }
}

/** A subject's name as the pinned title, with faint text after it, such as an `@id`. */
function subjectTitle(slot: HTMLElement, text: string, note?: string): void {
  const title = createDiv(slot, { cls: "hueke-subject", attr: { title: text } });
  createSpan(title, { cls: "hueke-subject-name", text });
  if (note !== undefined) createSpan(title, { cls: "hueke-sub hueke-title-id", text: note });
}

/** An entity as the title: its display name with its `@id`, or the `@id` alone without one. */
function entityTitle(ledger: Hueke, slot: HTMLElement, id: string): void {
  const entity = entityList(ledger).find((e) => e.id === id);
  if (!entity || entity.name === entity.id) subjectTitle(slot, `@${id}`);
  else subjectTitle(slot, entity.name, `@${id}`);
}
