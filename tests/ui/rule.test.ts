// The planning tab's lists of schedules and installment plans, and the page of one: what it says,
// and its periods.

import { Hueke, parse } from "@hueke/hueke";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../srcs/i18n";
import { PlanningTab } from "../../srcs/ui/views/planning";
import { TransactionForm } from "../../srcs/ui/views/forms/transaction";
import { after, contextOf, DECLARATIONS, settle, surface, type FakeElement } from "../helpers";

const TODAY = "2026-12-10";
const TEXT = `${DECLARATIONS}
schedule %rent "Rent" @landlord #home
    from 2026-10-05
    every 1 month
    until 2027-06-30
    skip 2026-12
    override 2027-01 date 2027-01-08
    Expenses:Housing   15000 NTD  #housing
    Bank:Checking

schedule %power ! "Power"
    from 2026-11-20
    every 1 month
    Expenses:Housing   1200 NTD
    Bank:Checking

schedule %net "Internet"
    from 2026-12-31
    every 1 month
    from 2027-02-25
    every 2 week
    Expenses:Housing   599 NTD
    Bank:Checking

2026-11-06 * %rent/2026-11 "Rent and repairs"
    Expenses:Housing   15800 NTD
    Bank:Checking

account Liabilities:Card %card
    statement
        from 2026-09-25
        every 1 month
        due +15 days

2026-10-01 "Scooter"
    Assets:Scooter     60000 NTD
    Liabilities:Loan  -60000 NTD  #installment:scooter

installment %scooter "Scooter"
    principal 60000 NTD
    count 12
    method amortized
    rate 6%
    from 2026-11-15
    every 1 month
    override n7..n12 rate 4.8%
    Liabilities:Loan    amount
    Expenses:Interest   interest
    Bank:Checking

2026-12-01 "Cooler"
    Assets:Cooler      10000 NTD
    Liabilities:Plan  -10000 NTD  #installment:cooler

installment %cooler "Cooler"
    principal 10000 NTD
    count 3
    method zero-rate
    fee 50 NTD
    absorb first
    follows card
    Liabilities:Plan    amount
    Expenses:Fee        fee
    Liabilities:Card
`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00+08:00`) });
});
afterEach(() => {
  vi.useRealTimers();
});

function planning(state: { view?: string; rule?: string }, text = TEXT) {
  const hueke = new Hueke({ now: TODAY });
  hueke.load("main.hueke", parse("main.hueke", text));
  hueke.init("main.hueke");
  const { el, html } = surface();
  const context = contextOf(hueke, { settings: { flipIncomeExpense: false } });
  const tab = new PlanningTab();
  tab.restore(tab.parse(state));
  const draw = (): void => {
    html.textContent = "";
    tab.render(context.c, html);
  };
  context.redrawWith(draw);
  draw();
  const period = (label: string): FakeElement => {
    const found = el.all("hueke-period").find((x) => x.dataset.period === label);
    if (!found) throw new Error(`no period ${label}`);
    return found;
  };
  return {
    ...context,
    el,
    tab,
    period,
    labels: () => el.all("hueke-period").map((x) => x.dataset.period),
    /** What the page says under a name. */
    fact: (name: string): string | undefined => {
      const [dl] = el.all("hueke-rule-facts");
      const at = dl?.tags("dt").findIndex((x) => x.textContent === name) ?? -1;
      return at < 0 ? undefined : dl?.tags("dd")[at]?.textContent;
    },
    lines: () => el.all("hueke-rule-line").map((x) => x.textContent),
  };
}

const ofRule = (rule: string, text?: string) => planning({ view: "rules", rule }, text);
const monthly = (day: number): string =>
  t("step.monthly", { day: t("step.day", { day: String(day) }) });

describe("the lists", () => {
  it("name each schedule with how it repeats, and what is next or overdue", () => {
    const { el } = planning({ view: "rules" });
    const rows = el.all("is-schedule").flatMap((x) => x.all("hueke-period"));
    expect(rows.map((x) => x.dataset.rule)).toEqual(["rent", "power", "net"]);
    const [rent, power] = rows.map((x) => x.textContent);
    expect(rent).toContain(monthly(5));
    expect(rent).toContain(t("rule.next", { date: "2027-01-08" }));
    expect(power).toContain(t("rule.overdue", { count: "1", date: "2026-11-20" }));
  });

  it("name each plan with how many of its periods are done", () => {
    const { el } = planning({ view: "rules" });
    const [scooter, cooler] = el
      .all("is-installment")
      .flatMap((x) => x.all("hueke-period"))
      .map((x) => x.textContent);
    expect(scooter).toContain("1/12");
    expect(cooler).toContain("0/3");
    expect(cooler).toContain(t("step.follows", { account: "Liabilities:Card" }));
  });

  it("say when there are none", () => {
    const { el } = planning({ view: "rules" }, DECLARATIONS);
    for (const kind of ["schedule", "installment"] as const)
      expect(el.textContent).toContain(t(`rule.none.${kind}`));
  });

  it("open for a state saved when each kind was a view of its own", () => {
    for (const view of ["schedule", "installment"])
      expect(planning({ view }).tab.save()).toEqual({ quote: "", view: "rules", rule: "" });
  });
});

describe("what a rule says", () => {
  it("is how a schedule repeats, until when, and how it is recorded", () => {
    const { fact } = ofRule("rent");
    expect(fact(t("ruleFact.repeats"))).toBe(monthly(5));
    expect(fact(t("ruleFact.span"))).toBe("2026-10-05 – 2027-06-30");
    expect(fact(t("ruleFact.posting"))).toBe(t("rule.automatic"));
    expect(ofRule("power").fact(t("ruleFact.posting"))).toBe(t("rule.byHand"));
    expect(ofRule("power").fact(t("ruleFact.span"))).toBe(
      t("ruleFact.noEnd", { date: "2026-11-20" }),
    );
  });

  it("lists each segment from its day", () => {
    const text = ofRule("net").fact(t("ruleFact.repeats")) ?? "";
    const last = t("step.monthly", { day: t("step.dayOrLast", { day: "31" }) });
    const weeks = t("step.weeks", { n: "2", weekday: t("weekday.thursday") });
    expect(text).toBe(
      t("ruleFact.since", { date: "2026-12-31", step: last }) +
        t("ruleFact.since", { date: "2027-02-25", step: weeks }),
    );
  });

  it("lists the periods skipped and changed", () => {
    const text = ofRule("rent").fact(t("ruleFact.changes")) ?? "";
    expect(text).toContain(
      t("ruleFact.change", { periods: "2026-12", change: t("period.skipped") }),
    );
    expect(text).toContain(t("ruleFact.to.date", { value: "2027-01-08" }));
    expect(ofRule("power").fact(t("ruleFact.changes"))).toBeUndefined();
  });

  it("is the interest of a plan, with the periods at another rate", () => {
    const { fact, lines } = ofRule("scooter");
    expect(fact(t("ruleFact.principal"))).toBe("60,000 NTD");
    expect(fact(t("ruleFact.interest"))).toContain(t("ruleFact.rate", { rate: "6%" }));
    expect(fact(t("ruleFact.fee"))).toBeUndefined();
    const changes = fact(t("ruleFact.changes"));
    expect(changes).toContain(t("rule.number", { n: "7–12" }));
    expect(changes).toContain(t("ruleFact.rate", { rate: "4.8%" }));
    expect(lines()).toEqual([
      `Liabilities:Loan${t("ruleFact.slot.amount")}`,
      `Expenses:Interest${t("ruleFact.slot.interest")}`,
      `Bank:Checking${t("ruleFact.rest")}`,
    ]);
  });

  it("is the card a plan follows, its fee, and where the difference goes", () => {
    const { fact } = ofRule("cooler");
    const text = fact(t("ruleFact.repeats"));
    expect(text).toContain(t("step.follows", { account: "Liabilities:Card" }));
    expect(text).toContain(monthly(25));
    expect(fact(t("ruleFact.interest"))).toBe(t("ruleFact.noInterest"));
    expect(fact(t("ruleFact.fee"))).toBe(t("ruleFact.each", { amount: "50 NTD" }));
    expect(fact(t("ruleFact.rounding"))).toContain(t("ruleFact.absorb.first"));
  });
});

describe("the template of a rule", () => {
  it("shows each account as a transaction does, with its amount and its own tags", () => {
    const { el, fact, lines } = ofRule("rent");
    expect(lines()).toEqual(["Expenses:Housing15,000 NTD#housing", "Bank:Checking-15,000 NTD"]);
    const [first] = el.all("hueke-rule-line");
    expect(first?.all("hueke-type-expense")).toHaveLength(1);
    expect(fact(t("transaction.tags"))).toBe("#home");
    expect(fact(t("transaction.entities"))).toContain("landlord");
  });

  it("opens an account", () => {
    const { el, opened } = ofRule("rent");
    el.all("hueke-rule-account")[1]?.fire("click");
    expect(opened).toMatchObject([{ tab: "account", account: "Bank:Checking" }]);
  });
});

describe("the periods", () => {
  it("are listed the latest first, with their state and what they change", () => {
    const { labels, period } = ofRule("rent");
    expect(labels()).toEqual(["2027-03", "2027-02", "2027-01", "2026-12", "2026-11", "2026-10"]);
    expect(period("2026-12").classList.contains("is-skipped")).toBe(true);
    expect(period("2027-01").textContent).toContain("2027-01-08");
    expect(period("2027-01").classList.contains("is-upcoming")).toBe(true);
    const changed = period("2026-11").textContent;
    for (const part of ["2026-11-06", "Rent and repairs", "15,000 NTD", "15,800 NTD"])
      expect(changed).toContain(part);
    expect(changed).not.toContain(t("period.posted"));
    expect(period("2026-10").textContent).toContain(t("period.posted"));
    expect(period("2026-10").all("hueke-period-changes")).toEqual([]);
  });

  it("are overdue when not recorded by hand", () => {
    const { period } = ofRule("power");
    expect(period("2026-11").classList.contains("is-overdue")).toBe(true);
  });

  it("show later ones when asked", () => {
    const { el, labels } = ofRule("scooter");
    expect(labels()[0]).toBe("2027-02");
    el.one("hueke-rule-later").fire("click");
    expect(labels()).toHaveLength(12);
    expect(el.all("hueke-rule-later")).toEqual([]);
  });

  it("come to all that is paid of a plan, over how much of it is repaid", () => {
    const { el, period } = ofRule("scooter");
    expect(period("2026-11").textContent).toContain("5,164 NTD");
    expect(el.one("hueke-rule-progress").textContent).toContain("4,864 NTD");
    expect(ofRule("cooler").period("2026-12").textContent).toContain("3,384 NTD");
  });

  it("open their transaction, and nothing without one", () => {
    const { period, popups } = ofRule("rent");
    period("2027-02").fire("click");
    expect(popups).toEqual([]);
    period("2026-11").fire("click");
    expect(popups).toEqual([{ kind: "transaction", id: "rent/2026-11" }]);
  });
});

describe("recording a period", () => {
  const recordable = (rule: string): (string | undefined)[] =>
    ofRule(rule)
      .el.all("hueke-period")
      .filter((x) => x.all("hueke-period-record").length > 0)
      .map((x) => x.dataset.period);

  it("is offered for those overdue and the next one that is to happen", () => {
    // December's is skipped.
    expect(recordable("rent")).toEqual(["2027-01"]);
    expect(recordable("power")).toEqual(["2026-12", "2026-11"]);
    expect(recordable("scooter")).toEqual(["2026-12"]);
  });

  it("opens the form of its transaction, filled in", async () => {
    const { c, period, popups, written } = ofRule("power");
    period("2026-11").one("hueke-period-record").fire("click");
    const [link] = popups;
    if (link?.kind !== "form") throw new Error("no form");
    expect(link.seed).toEqual({ mode: "edit", id: "power/2026-11", planned: "2026-11-20" });
    const form = new TransactionForm(link.seed);
    expect(form.title()).toBe(t("rule.record"));
    const { el, html } = surface();
    form.render(c, html);
    expect(el.one("hueke-form-rule").textContent).toContain("1,200 NTD");
    const write = el.tags("button").find((b) => b.textContent === t("form.write"));
    write?.fire("click");
    await settle();
    const text = after(written[0]?.edits ?? [], "main.hueke");
    expect(text).toContain("\n2026-11-20 %power/2026-11\n");
  });

  it("of a period moved to another day starts from that day", () => {
    const { period, popups } = ofRule("rent");
    period("2027-01").one("hueke-period-record").fire("click");
    expect(popups).toEqual([
      { kind: "form", seed: { mode: "edit", id: "rent/2027-01", planned: "2027-01-08" } },
    ]);
  });
});

describe("the page of a rule", () => {
  it("says when the ledger no longer has it", () => {
    expect(ofRule("gone").el.textContent).toContain(t("rule.gone"));
  });

  it("is kept in the saved state", () => {
    expect(ofRule("rent").tab.save()).toEqual({ quote: "", view: "rules", rule: "rent" });
  });
});
