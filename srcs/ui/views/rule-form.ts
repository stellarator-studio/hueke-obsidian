// The form of a schedule or an installment plan, in a dialog over the page: the same one for a new
// one and to change one. A change is from the next period on, unless another is chosen or the rule
// is changed as it was from the start; the form then shows what it says there. What is written is
// worked out in ledger/rule-edit.ts.

import type { Hueke, PropertyLine } from "@hueke/hueke";
import { t, type MessageKey } from "../../i18n";
import { monthOf, shiftMonth, todayIn } from "../../ledger/calendar";
import { halfWidth, turnedNumber } from "../../ledger/input";
import { findRule, periodRows, type AnyRule } from "../../ledger/period-list";
import { referenceLabel, referenceText } from "../../ledger/notes";
import { referenceOf, wordsIn } from "../../ledger/record-words";
import {
  addedRule,
  changeable,
  changedRule,
  excepted,
  needs,
  newRule,
  nextAnchor,
  periodsOfNew,
  ruleDraft,
  rulePeriods,
  splits,
  type AmountText,
  type RuleDraft,
  type RuleEdit,
  type TemplateLine,
} from "../../ledger/rule-edit";
import { billingAccounts } from "../../ledger/statements";
import { tagsByUse } from "../../ledger/tags";
import { reportCommodity } from "../../ledger/valuation";
import { clear, createDiv, createEl, createSpan } from "../dom";
import type { RuleSeed } from "../host";
import { addChip, addText, amountChip, chipField, menuChip, valueChip } from "./chips";
import { entityItems } from "./conditions";
import { button, entityChip, iconButton } from "./controls";
import {
  accountProblem,
  amountProblem,
  FormFoot,
  formField,
  formHeading,
  formRow,
  recordProblem,
} from "./form-foot";
import { accountChoice, commodityItems } from "./form-items";
import type { PageContext, PopupContent } from "./page";
import { dateField } from "./pickers/date";
import { exceptionText } from "./rule-facts";

const UNITS = ["day", "week", "month", "quarter", "year"] as const;
/** How many of the coming periods a change can be chosen to start from. */
const CHOICES = 12;

export class RuleForm implements PopupContent {
  #draft: RuleDraft | undefined;
  /** What the form was filled with, to tell what changed; none for a new one. */
  #was: RuleDraft | undefined;
  /** Whether the ID was typed; until then it follows the description. */
  #named = false;
  readonly #foot = new FormFoot();

  constructor(readonly seed: RuleSeed) {}

  title(): string {
    const { kind, id } = this.seed;
    return t(`ruleForm.${id === undefined ? "new" : "edit"}.${kind}`);
  }

  heading(_c: PageContext, el: HTMLElement): void {
    formHeading(el, t(`period.${this.seed.kind}`), this.title());
  }

  render(c: PageContext, el: HTMLElement): void {
    const at = todayIn(c.ledger);
    const rule = this.seed.id === undefined ? undefined : findRule(c.ledger, this.seed.id);
    const d = (this.#draft ??= this.#start(c, rule, at));
    if (!d) {
      createDiv(el, { cls: "hueke-empty", text: t("rule.gone") });
      return;
    }
    const form = this.#foot.form(el);
    form.classList.add(`is-${d.kind}`);
    // From a period on, what a plan began with is not asked for: it cannot change midway.
    const whole = d.since === undefined;
    if (rule) this.#drawSince(c, form, rule, d, at);
    this.#drawNames(c, form, d);
    if (d.kind === "installment") this.#drawPlan(c, form, d, whole);
    this.#drawCycle(c, form, d, whole);
    this.#drawPosting(c, form, d);
    createEl(createDiv(form, { cls: "hueke-form-section" }), "h4", { text: t("ruleFact.lines") });
    this.#drawLines(c, createDiv(form, { cls: "hueke-form-body" }), d);
    this.#drawExceptions(c, form, d);
    this.#foot.draw(c, form, {
      ...(!rule && { file: c.ledger.root }),
      hint: () => this.#hint(c, rule, d, at),
      text: () => this.#edit(c, at).text,
      patch: () => this.#edit(c, at).patches,
      unfilled: () => d.words.anchor.trim() === "" || d.lines.every((l) => l.account === ""),
    });
  }

  #start(c: PageContext, rule: AnyRule | undefined, at: string): RuleDraft | undefined {
    const { ledger } = c;
    if (this.seed.id === undefined) {
      // From the past, its periods would post at once beside what is already recorded.
      const next = `${shiftMonth(monthOf(at), 1)}-${at.slice(8)}`;
      const from = recordProblem(ledger, next) === undefined ? next : `${next.slice(0, 8)}28`;
      return newRule(this.seed.kind, from, reportCommodity(ledger, "") ?? "");
    }
    if (!rule) return undefined;
    return this.#filled(ledger, rule, at, changeable(ledger, rule, at)[0]?.n);
  }

  /** Fills the form with what the rule says from a period on, and remembers it. */
  #filled(ledger: Hueke, rule: AnyRule, at: string, since?: number): RuleDraft | undefined {
    this.#was = ruleDraft(ledger, rule, at, since);
    return ruleDraft(ledger, rule, at, since);
  }

  #edit(c: PageContext, at: string): RuleEdit {
    const d = this.#draft;
    const words = { unreadable: t("form.unreadable"), noAccount: t("form.noAccount") };
    if (!d) throw new Error(words.unreadable);
    if (this.seed.id === undefined) return addedRule(c.ledger, d, words);
    const found = this.#was && changedRule(c.ledger, this.seed.id, this.#was, d, at, words);
    if (!found) throw new Error(t("rule.gone"));
    return found;
  }

  /** What the change does besides: the schedule it begins, or the past it changes. */
  #hint(c: PageContext, rule: AnyRule | undefined, d: RuleDraft, at: string): string {
    if (!rule) return d.from !== "" && d.from <= at ? t("ruleForm.past", { date: d.from }) : "";
    if (this.#was && splits(d, this.#was))
      return t("ruleForm.split", { id: nextAnchor(c.ledger, rule.record.id) });
    if (d.since !== undefined) return "";
    const posted = periodRows(c.ledger, rule.record.id, at, 0).filter((r) => r.posted).length;
    return posted === 0 ? "" : t("ruleForm.posted", { count: String(posted) });
  }

  /** From which period the change is: one of those to come, or all of them. */
  #drawSince(c: PageContext, form: HTMLElement, rule: AnyRule, d: RuleDraft, at: string): void {
    const coming = changeable(c.ledger, rule, at).slice(0, CHOICES);
    if (coming.length === 0) return;
    const field = formField(formRow(form), t("ruleForm.since"));
    menuChip(field.row, c.host, {
      choices: [
        ...coming.map((p) => ({
          value: String(p.n),
          title: t("ruleForm.from", { period: p.label, n: String(p.n) }),
        })),
        { value: "", title: t("ruleForm.whole") },
      ],
      value: String(d.since ?? ""),
      field: t("ruleForm.since"),
      always: true,
      onChange: (value) => {
        const before = this.#was;
        const next = this.#filled(c.ledger, rule, at, value === "" ? undefined : Number(value));
        if (before && next) keepChanges(d, before, next);
        this.#draft = next;
        this.#foot.changed();
        c.redraw();
      },
    });
  }

  #drawNames(c: PageContext, form: HTMLElement, d: RuleDraft): void {
    const { ledger } = c;
    const row = formRow(form);
    const name = formField(row, t("form.description"));
    const id = this.seed.id === undefined ? formField(row, t("transaction.id")) : undefined;
    let anchor: HTMLInputElement | undefined;
    const tell = (): void => {
      const text = d.words.anchor;
      id?.tell(text === "" ? undefined : recordProblem(ledger, `2000-01-01 %${text}`));
    };
    this.#text(name.row, d.description, t("form.description"), "hueke-form-name", (v) => {
      d.description = v;
      if (!id || this.#named) return;
      const own = v.trim().replace(/\s+/g, "-");
      d.words.anchor =
        own !== "" && recordProblem(ledger, `2000-01-01 %${own}`) === undefined ? own : "";
      if (anchor) anchor.value = d.words.anchor;
    });
    if (id)
      anchor = this.#text(id.row, d.words.anchor, t("transaction.id"), "hueke-form-name", (v) => {
        this.#named = true;
        d.words.anchor = halfWidth(v).trim().replace(/^%/, "");
        tell();
      });
    const words = formRow(form);
    chipField(formField(words, t("transaction.entities")).row, {
      items: entityItems(ledger),
      selected: wordsIn(d.words.entities),
      add: t("form.addEntity"),
      oneByOne: true,
      sheet: t("transaction.entities"),
      read: (text) => halfWidth(text).replace(/^@/, ""),
      problem: (x) => recordProblem(ledger, `2000-01-01 @${x}`),
      card: (box, x) => {
        const r = referenceOf(x);
        entityChip(box, { ...referenceLabel(ledger, r), title: referenceText(r) });
      },
      onChange: (selected) => {
        d.words.entities = selected.join(" ");
        this.#foot.changed();
      },
    });
    chipField(formField(words, t("transaction.tags")).row, {
      items: tagsByUse(ledger)
        .filter((x) => x.key.startsWith("tag:"))
        .map((x) => ({ id: x.key.slice(4), label: x.key.slice(4), count: x.count })),
      selected: wordsIn(d.words.tags),
      add: t("form.addTag"),
      sheet: t("transaction.tags"),
      read: (text) => halfWidth(text).replace(/^#/, ""),
      problem: (x) => recordProblem(ledger, `2000-01-01 #${x}`),
      label: (x) => `#${x}`,
      onChange: (selected) => {
        d.words.tags = selected.join(" ");
        this.#foot.changed();
      },
    });
  }

  /** A plan's figures: all of them for the whole of it, its rate and fee from a period on. */
  #drawPlan(c: PageContext, form: HTMLElement, d: RuleDraft, whole: boolean): void {
    const row = formRow(form);
    if (whole) {
      this.#amount(c, row, t("ruleFact.principal"), d.principal);
      const count = formField(row, t("ruleForm.count"));
      this.#text(count.row, d.count, t("ruleForm.count"), "hueke-form-count", (v) => {
        d.count = halfWidth(v);
      });
      menuChip(formField(row, t("ruleFact.interest")).row, c.host, {
        choices: [
          { value: "zero-rate", title: t("ruleFact.noInterest") },
          { value: "amortized", title: t("ruleFact.amortized") },
        ],
        value: d.method,
        field: t("ruleFact.interest"),
        always: true,
        onChange: (v) => {
          d.method = v;
          this.#redraw(c);
        },
      });
    }
    if (d.method === "amortized") {
      const rate = formField(row, t("ruleForm.rate"));
      this.#text(rate.row, d.rate, t("ruleForm.rate"), "hueke-form-count", (v) => {
        d.rate = halfWidth(v);
      }).placeholder = "6%";
    }
    this.#amount(c, row, t("ruleFact.fee"), d.fee, () => {
      this.#redraw(c);
    });
    if (whole)
      menuChip(formField(row, t("ruleFact.rounding")).row, c.host, {
        choices: (["last", "first"] as const).map((x) => ({
          value: x,
          title: t(`ruleFact.absorb.${x}`),
        })),
        value: d.absorb,
        field: t("ruleFact.rounding"),
        always: true,
        onChange: (v) => {
          d.absorb = v;
          this.#foot.changed();
        },
      });
  }

  /** The card a plan follows, or the day and step of its own cycle; and where a schedule ends. */
  #drawCycle(c: PageContext, form: HTMLElement, d: RuleDraft, whole: boolean): void {
    const { ledger } = c;
    const row = formRow(form);
    const cards = d.kind === "installment" ? billingAccounts(ledger) : [];
    if (this.seed.id === undefined ? cards.length > 0 : d.follows !== "")
      menuChip(formField(row, t("ruleForm.with")).row, c.host, {
        choices: [
          ...(this.seed.id === undefined ? [{ value: "", title: t("ruleForm.own") }] : []),
          ...cards.map((b) => ({ value: b.anchor, title: b.account.id })),
        ],
        value: d.follows,
        field: t("ruleForm.with"),
        always: true,
        onChange: (v) => {
          d.follows = v;
          this.#redraw(c);
        },
      });
    if (d.follows === "") {
      const from = formField(row, t(whole ? "ruleForm.first" : "ruleForm.next"));
      this.#date(c, from.row, d.from, t("ruleForm.first"), (v) => {
        d.from = v;
        from.tell(recordProblem(ledger, v));
      });
      const every = formField(row, t("ruleForm.every"));
      this.#text(every.row, d.n, t("ruleForm.every"), "hueke-form-count", (v) => {
        d.n = halfWidth(v);
      });
      menuChip(every.row, c.host, {
        choices: UNITS.map((u) => ({ value: u, title: t(`cycle.unit.${u}`) })),
        value: d.unit,
        field: t("ruleForm.every"),
        always: true,
        onChange: (v) => {
          d.unit = v;
          this.#foot.changed();
        },
      });
    }
    if (d.kind !== "schedule") return;
    const end = formField(row, t("ruleForm.end"));
    menuChip(end.row, c.host, {
      choices: (["none", "until", "count"] as const).map((x) => ({
        value: x,
        title: t(`ruleForm.end.${x}`),
      })),
      value: d.end,
      field: t("ruleForm.end"),
      always: true,
      onChange: (v) => {
        d.end = v;
        this.#redraw(c);
      },
    });
    if (d.end === "until")
      this.#date(c, end.row, d.until, t("ruleForm.end.until"), (v) => {
        d.until = v;
        end.tell(v === "" ? undefined : recordProblem(ledger, v));
      });
    if (d.end === "count")
      this.#text(end.row, d.count, t("ruleForm.count"), "hueke-form-count", (v) => {
        d.count = halfWidth(v);
      });
  }

  #drawPosting(c: PageContext, form: HTMLElement, d: RuleDraft): void {
    menuChip(formField(formRow(form), t("ruleFact.posting")).row, c.host, {
      choices: [
        { value: "auto", title: t("rule.automatic") },
        { value: "hand", title: t("rule.byHand") },
      ],
      value: d.automatic ? "auto" : "hand",
      field: t("ruleFact.posting"),
      always: true,
      onChange: (v) => {
        d.automatic = v === "auto";
        this.#foot.changed();
      },
    });
  }

  /** The template: each line an account, and its amount, or what a plan works out there. */
  #drawLines(c: PageContext, body: HTMLElement, d: RuleDraft): void {
    clear(body);
    const { ledger, show } = c;
    if (d.kind === "installment")
      for (const slot of ["interest", "fee"] as const)
        if (
          needs(d, slot) &&
          !(this.#was && needs(this.#was, slot)) &&
          !d.lines.some((l) => l.slot === slot)
        )
          d.lines.splice(-1, 0, { account: "", number: "", commodity: "", slot });
    const list = createDiv(body, { cls: "hueke-form-postings" });
    const redraw = (): void => {
      this.#drawLines(c, body, d);
      this.#foot.changed();
    };
    for (const line of d.lines) {
      if (d.kind === "installment" && !needs(d, line.slot)) continue;
      const group = createDiv(list, { cls: "hueke-form-group" });
      const row = createDiv(group, { cls: "hueke-form-posting" });
      chipField(row, {
        ...accountChoice(c, t("page.tab.account")),
        selected: line.account === "" ? [] : [line.account],
        fixed: true,
        cls: "hueke-form-account",
        onChange: ([account]) => {
          line.account = account ?? "";
          redraw();
        },
      });
      const sum = createDiv(row, { cls: "hueke-form-sum" });
      if (d.kind === "installment" && line.number === "")
        createSpan(sum, { cls: "hueke-rule-word", text: slotName(line) });
      else {
        // Typed with the sign the page shows the account's amounts with.
        const turned = (n: string): string => (show.flips(line.account) ? turnedNumber(n) : n);
        amountChip(sum, {
          number: turned(line.number),
          commodity: line.commodity,
          commodities: () => commodityItems(ledger),
          sheet: line.account === "" ? t("col.amount") : line.account,
          onChange: (number, commodity) => {
            line.number = turned(number);
            line.commodity = commodity;
            told.textContent = amountProblem(ledger, line.number, commodity) ?? "";
            this.#foot.changed();
          },
        });
        if (d.lines.length > 2)
          iconButton(sum, "x", t("form.removePosting"), () => {
            d.lines = d.lines.filter((l) => l !== line);
            redraw();
          });
      }
      const told = createDiv(group, { cls: "hueke-form-told hueke-form-problem" });
      told.textContent = accountProblem(ledger, line.account) ?? "";
    }
    if (d.kind !== "schedule") return;
    addChip(createDiv(body, { cls: "hueke-form-row" }), addText(t("page.tab.account")), () => {
      const commodity = d.lines.at(-1)?.commodity ?? "";
      d.lines.push({ account: "", number: "", commodity });
      redraw();
    });
  }

  /** The periods left out or on another day, each a chip; a period alone is chosen to add one. */
  #drawExceptions(c: PageContext, form: HTMLElement, d: RuleDraft): void {
    const { row, tell } = formField(formRow(form), t("ruleFact.changes"));
    const none = (): void => {
      tell(t("ruleForm.noPeriods"));
    };
    const draw = (): void => {
      clear(row);
      for (const line of d.exceptions)
        valueChip(row, exceptionText(c, line), {
          remove: () => {
            set(d.exceptions.filter((x) => x !== line));
          },
        });
      addChip(row, addText(t("ruleForm.skip")), () => {
        const take = (period: string): void => {
          set([...d.exceptions, { kind: "property", key: "skip", value: period }]);
        };
        this.#askPeriod(c, row, "ruleForm.skip", take, none);
      });
      addChip(row, addText(t("ruleForm.move")), () => {
        const take = (period: string, day: string): void => {
          const value = `${period} date ${day}`;
          set([...d.exceptions, { kind: "property", key: "override", value }]);
        };
        this.#askPeriod(c, row, "ruleForm.move", take, none);
      });
    };
    const set = (exceptions: PropertyLine[]): void => {
      d.exceptions = exceptions;
      tell(undefined);
      draw();
      this.#foot.changed();
    };
    draw();
  }

  /**
   * The periods to choose from: those to come, or the first of a new rule, that the form neither
   * skips nor moves.
   */
  #choices(c: PageContext): readonly { readonly n: number; label: string; date: string }[] {
    const { ledger } = c;
    const d = this.#draft;
    const at = todayIn(ledger);
    if (!d) return [];
    const { id } = this.seed;
    if (id === undefined) {
      const all = periodsOfNew(ledger, d, at, CHOICES);
      const taken = excepted(all, d.exceptions);
      return all
        .filter((p) => !taken.has(p.n))
        .map((p) => ({ n: p.n, label: p.label, date: p.nominal }));
    }
    const rule = findRule(ledger, id);
    const taken = excepted(rule ? rulePeriods(ledger, rule, at) : [], d.exceptions);
    // One the ledger skips can be moved instead, once the form no longer skips it.
    return periodRows(ledger, id, at, CHOICES).filter(
      (r) => r.date > at && (r.state === "upcoming" || r.state === "skipped") && !taken.has(r.n),
    );
  }

  /**
   * Asks for one of the periods in the menu; to move it, then for its day. `none` runs when there
   * is none to choose, such as before a new rule has its days.
   */
  #askPeriod(
    c: PageContext,
    row: HTMLElement,
    what: "ruleForm.skip" | "ruleForm.move",
    take: (period: string, day: string) => void,
    none: () => void,
  ): void {
    const { ledger } = c;
    const coming = this.#choices(c);
    if (coming.length === 0) {
      none();
      return;
    }
    c.host.showMenu(
      coming.map((r) => ({
        title: `${t("rule.number", { n: String(r.n) })} · ${r.date}`,
        checked: false,
        onClick: () => {
          const period = this.seed.kind === "installment" ? `n${String(r.n)}` : r.label;
          if (what === "ruleForm.skip") {
            take(period, "");
            return;
          }
          let day = r.date;
          const box = createDiv(row, { cls: "hueke-form-row" });
          createSpan(box, { text: r.label });
          this.#date(c, box, day, t("ruleForm.move"), (v) => {
            day = v;
          });
          button(box, t("ruleForm.set"), () => {
            if (day !== r.date && recordProblem(ledger, day) === undefined) take(period, day);
          });
        },
      })),
      row,
    );
  }

  // ---- Fields ----

  #text(
    row: HTMLElement,
    value: string,
    label: string,
    cls: string,
    set: (value: string) => void,
  ): HTMLInputElement {
    const input = createEl(row, "input", {
      type: "text",
      value,
      cls,
      attr: { "aria-label": label },
    });
    input.addEventListener("input", () => {
      set(input.value);
      this.#foot.changed();
    });
    return input;
  }

  #date(
    c: PageContext,
    row: HTMLElement,
    value: string,
    label: string,
    set: (value: string) => void,
  ): void {
    dateField(createDiv(row, { cls: "hueke-form-date" }), {
      value,
      placeholder: "2027-01-05",
      weekStart: c.ledger.settings.weekStart,
      today: () => todayIn(c.ledger),
      label,
      onInput: (v) => {
        set(halfWidth(v));
        this.#foot.changed();
      },
    }).setAttribute("aria-label", label);
  }

  #amount(
    c: PageContext,
    row: HTMLElement,
    label: string,
    amount: AmountText,
    done?: () => void,
  ): void {
    const field = formField(row, label);
    amountChip(field.row, {
      ...amount,
      commodities: () => commodityItems(c.ledger),
      sheet: label,
      onChange: (number, commodity) => {
        const before = amount.number === "";
        Object.assign(amount, { number, commodity });
        field.tell(amountProblem(c.ledger, number, commodity));
        this.#foot.changed();
        if (before !== (number === "")) done?.();
      },
    });
  }

  #redraw(c: PageContext): void {
    this.#foot.changed();
    c.redraw();
  }
}

/** What a line of a plan is for: `Principal`, or what it is paid from. */
const slotName = (l: TemplateLine): string => {
  const key: MessageKey = l.slot ? `ruleFact.slot.${l.slot}` : "ruleForm.paidFrom";
  return t(key);
};

/** Puts what was changed in a form into `next`, filled for another period. */
function keepChanges(now: RuleDraft, before: RuleDraft, next: RuleDraft): void {
  const same = (key: keyof RuleDraft): boolean =>
    JSON.stringify(now[key]) === JSON.stringify(before[key]);
  // The day is of the period chosen: one typed for another says nothing of this one.
  const changed = Object.entries(now).filter(
    ([key]) => key !== "since" && key !== "from" && !same(key as keyof RuleDraft),
  );
  Object.assign(next, Object.fromEntries(changed));
}
