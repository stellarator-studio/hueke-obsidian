// The query tab: what happened under a set of conditions, where an account, an entity, a tag and a
// breakdown name are all conditions, to combine freely. The pinned title is what the query is
// about: the one entity, tag or breakdown name, or the commodities exchanged. One account on its
// own, with its breadcrumb and reconciliation, is the account tab's.
//
// The query lists what it finds, without totals by account: the entity's declaration or the
// tag's anchor for one entity or tag, or the summary of the event that defines it, and for a
// primary tag its members' income or expense by category, a donut per commodity; then a
// timeline, noting the days outside the event's. For a primary tag, the summary and the timeline
// are two views, as tabs, one shown at a time; a group ledger's tag has its cost split as a third
// view between them, and these tabs whether or not it is a primary tag. Under accounts, the timeline lists the postings
// that match; with no account, transactions that carry the entities and tags chosen themselves
// as one card, and the other postings that match as cards of their own. With a breakdown
// condition the timeline lists breakdown lines.

import type { Hueke } from "@hueke/hueke";
import { t } from "../../../i18n";
import type { HeaderSlots, PageContext, PageTab } from "../context";
import { entityList } from "../../../ledger/entities";
import { hasConditions, lines, list, queryFeed, type Condition } from "../../../ledger/filters";
import { savedObject } from "../../../ledger/saved";
import { isPrimaryTag, keyOfTag, textOfKey } from "../../../ledger/tags";
import { createDiv, createEl, createSpan } from "../../dom";
import { accountLink } from "../../host";
import { breakdownLines } from "./breakdown";
import { entityFacts } from "./entity";
import { feedCounts, feedTimeline, type Period } from "../feed";
import { tabStrip } from "../controls";
import { groupTable } from "./members";
import { groupOfTag } from "../../../ledger/groups";
import { TimelineState, type TimelineSaved } from "../timeline-state";
import { tagAnchor, tagDonuts, tagPeriod, type Side } from "./tag";
import { commoditiesText } from "../conditions";

const CONDITIONS: readonly Condition[] = [
  "accounts",
  "commodity",
  "involves",
  "time",
  "axis",
  "who",
  "tag",
  "status",
  "breakdown",
  "all",
  "names",
];
/** For a primary tag or a group's tag, what is shown: its summary, cost split or timeline. */
const VIEWS = ["summary", "split", "timeline"] as const;
type View = (typeof VIEWS)[number];

/** A view's name on its tab. */
const viewName = (v: View): string => (v === "split" ? t("group.table") : t(`query.view.${v}`));

/**
 * The conditions, newest first by default, and the days drawn; the side a primary tag's donuts
 * were switched to, "" until they are; and a primary tag's view. Both are always saved: the page
 * keeps what a new state leaves out, so a field left out at its default would never go back.
 */
interface QueryState extends TimelineSaved {
  readonly side: Side | "";
  readonly view: View;
}

export class QueryTab implements PageTab<QueryState> {
  readonly #timeline = new TimelineState(CONDITIONS);
  readonly conditions = this.#timeline.conditions;
  readonly order = this.#timeline.order;
  /** The side a primary tag's donuts were switched to; ignored while its members lack it. */
  #side: Side | undefined;
  /** For a primary tag or a group's tag, the view shown; the summary by default. */
  #view: View = "summary";

  parse(state: unknown): QueryState {
    const s = savedObject(state);
    return {
      ...this.#timeline.parse(s),
      side: s.side === "income" || s.side === "expense" ? s.side : "",
      view: VIEWS.find((v) => v === s.view) ?? "summary",
    };
  }

  save(): QueryState {
    return {
      ...this.#timeline.save(),
      side: this.#side ?? "",
      view: this.#view,
    };
  }

  restore(state: QueryState): void {
    this.#timeline.restore(state);
    this.#side = state.side === "" ? undefined : state.side;
    this.#view = state.view;
  }

  /**
   * The tag the query is about and its views, when it has views of its own: one tag, and no
   * breakdown name; a summary and a timeline when some transaction has it as its primary tag, and
   * a cost split between them when it is a group ledger's tag.
   */
  #views(c: PageContext): { readonly key: string; readonly views: readonly View[] } | undefined {
    const f = this.#timeline.filters;
    const tags = list(f.tag).map(keyOfTag);
    const [key] = tags;
    if (tags.length !== 1 || key === undefined || lines(f.breakdown).length > 0) return undefined;
    if (groupOfTag(c.ledger, key)) return { key, views: VIEWS };
    if (isPrimaryTag(c.ledger, key)) return { key, views: ["summary", "timeline"] };
    return undefined;
  }

  /** The view shown among `views`: the one chosen, or the summary when the tag lacks it. */
  #shown(views: readonly View[]): View {
    return views.includes(this.#view) ? this.#view : "summary";
  }

  /**
   * What the query is about, before its timeline: the entity's declaration for one entity; for one
   * tag, its anchor or event summary and its donuts. Returns the days of the event that defines
   * the tag.
   */
  #summary(c: PageContext, el: HTMLElement): Period | undefined {
    const f = this.#timeline.filters;
    const who = list(f.who);
    const [tag, ...more] = list(f.tag).map(keyOfTag);
    if (who.length === 1) entityFacts(c, el, who[0] ?? "");
    if (tag === undefined || more.length > 0) return undefined;
    const period = tagAnchor(c, el, tag);
    tagDonuts(c, el, tag, f, this.#side, (x) => {
      this.#side = x;
      c.redraw();
    });
    return period;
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
    // A tag's views as tabs, as the overview has its views.
    const tag = this.#views(c);
    if (tag === undefined) return;
    tabStrip(
      createDiv(slots.below, { cls: "hueke-mode-bar" }),
      tag.views.map((v) => [v, viewName(v)] as const),
      this.#shown(tag.views),
      (value) => {
        c.navigate(() => {
          this.#view = tag.views.find((v) => v === value) ?? "summary";
        });
      },
    );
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
    const tags = list(f.tag).map(keyOfTag);
    // A tag with views of its own shows one of them at a time; anything else, the summary and
    // the timeline.
    const tag = this.#views(c);
    const view = tag && this.#shown(tag.views);
    let period: Period | undefined;
    if (tag === undefined || view === "summary") period = this.#summary(c, el);
    if (tag !== undefined) {
      if (view === "summary") return;
      if (view === "split") {
        groupTable(c, el, tag.key);
        return;
      }
      period = tagPeriod(c, tag.key);
    }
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
