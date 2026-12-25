import type { Hueke } from "@hueke/hueke";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../srcs/i18n";
import { addDays, today } from "../../srcs/ledger/calendar";
import { statementLink } from "../../srcs/ui/host";
import { CalendarTab } from "../../srcs/ui/views/calendar";
import { TodoList } from "../../srcs/ui/views/todo";
import {
  after,
  contextOf,
  DECLARATIONS,
  ledger,
  settle,
  surface,
  type FakeElement,
} from "../helpers";

/** A view on a ledger, drawn again whenever it asks to be. */
function drawn(view: TodoList | CalendarTab, hueke: Hueke) {
  const ctx = contextOf(hueke);
  let { el, html } = surface();
  const draw = (): void => {
    ({ el, html } = surface());
    view.render(ctx.c, html);
  };
  ctx.redrawWith(draw);
  draw();
  return {
    ...ctx,
    get el(): FakeElement {
      return el;
    },
    button(label: string): FakeElement {
      const found = el
        .tags("button")
        .find((b) => b.textContent === label || b.getAttribute("aria-label") === label);
      if (!found) throw new Error(`no button ${label}`);
      return found;
    },
  };
}

const texts = (el: FakeElement, cls: string): string[] => el.all(cls).map((x) => x.textContent);

/** The list with its rows shown. */
function opened(hueke: Hueke): ReturnType<typeof drawn> {
  const list = drawn(new TodoList(), hueke);
  list.el.one("hueke-todo-line").fire("click");
  return list;
}

describe("TodoList", () => {
  const OCCURRED = t("transaction.occurrence.occurred");
  const planned = (date: string, name: string, account = "Expenses:Other"): string => `
${date} ! "${name}"
    ${account}   100 NTD
    Assets:Cash     -100 NTD
`;

  it("draws nothing when nothing waits", () => {
    expect(drawn(new TodoList(), ledger(DECLARATIONS)).el.textContent).toBe("");
  });

  it("is one line, saying how many wait and are overdue, until it is pressed", () => {
    const records = planned(addDays(today(), -2), "Rent") + planned(today(), "Power");
    const list = drawn(new TodoList(), ledger(`${DECLARATIONS}${records}`));
    const line = (): FakeElement => list.el.one("hueke-todo-line");
    expect(line().textContent).toContain(t("calendar.todo.count", { count: 2 }));
    expect(texts(line(), "hueke-error")).toEqual([t("calendar.todo.overdue", { count: 1 })]);
    expect(line().getAttribute("aria-expanded")).toBe("false");
    expect(list.el.all("hueke-todo-row")).toEqual([]);
    line().fire("click");
    expect(line().getAttribute("aria-expanded")).toBe("true");
    expect(texts(list.el, "hueke-todo-title")).toEqual(["Rent", "Power"]);
    line().fire("click");
    expect(list.el.all("hueke-todo-row")).toEqual([]);
  });

  it("says a planned transaction occurred, in the ledger, at once when the check finds nothing", async () => {
    const list = opened(ledger(`${DECLARATIONS}${planned(today(), "Rent")}`));
    expect(texts(list.el, "hueke-todo-title")).toEqual(["Rent"]);
    list.button(OCCURRED).fire("click");
    await settle();
    expect(list.written).toHaveLength(1);
    const text = after(list.written[0]?.edits ?? [], "main.hueke") ?? "";
    expect(text).toContain('"Rent"');
    expect(text).not.toContain('! "Rent"');
  });

  it("opens the transaction of a row", () => {
    const list = opened(ledger(`${DECLARATIONS}${planned(today(), "Rent")}`));
    list.el.one("hueke-todo-open").fire("click");
    expect(list.popups).toEqual([{ kind: "transaction", id: "~1" }]);
  });

  it("shows five, and the rest once asked for", () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map((i) => planned(today(), `Plan ${String(i)}`));
    const list = opened(ledger(`${DECLARATIONS}${many.join("")}`));
    expect(list.el.all("hueke-todo-row")).toHaveLength(5);
    expect(texts(list.el, "hueke-todo-more")).toEqual([t("calendar.todo.more", { count: 2 })]);
    list.el.one("hueke-todo-more").fire("click");
    expect(list.el.all("hueke-todo-row")).toHaveLength(7);
    expect(list.el.all("hueke-todo-more")).toEqual([]);
  });

  it("leads to a statement to pay, which has no button", () => {
    // Closed five days ago, so its label is that day's month.
    const closed = addDays(today(), -5);
    const list = opened(
      ledger(`${DECLARATIONS}
account Liabilities:CreditCard %card
    primary NTD
    statement
        from ${closed}
        every 1 month
        due +7 days

${addDays(closed, -3)} * "Supermarket"
    Expenses:Groceries        2700 NTD
    Liabilities:CreditCard   -2700 NTD
`),
    );
    expect(texts(list.el, "hueke-todo-title")).toEqual([
      t("calendar.due", { account: "CreditCard" }),
    ]);
    expect(list.el.tags("button")).toEqual([]);
    list.el.one("hueke-todo-open").fire("click");
    expect(list.opened).toEqual([statementLink("Liabilities:CreditCard", closed.slice(0, 7))]);
  });

  describe("the periods of schedules and plans", () => {
    const RECORD = t("rule.record");
    const power = (mark: string, from: string): string => `
schedule %power${mark} "Power"
    from ${from}
    every 1 month
    Expenses:Other   1200 NTD
    Assets:Cash
`;
    const chips = (el: FakeElement): FakeElement[] => el.all("hueke-kind-period");

    it("records one that is overdue, with the form filled in for its day", () => {
      const day = addDays(today(), -3);
      const list = opened(ledger(`${DECLARATIONS}${power(" !", day)}`));
      expect(texts(list.el, "hueke-todo-title")).toEqual(["Power"]);
      expect(texts(list.el.one("hueke-todo-note"), "hueke-error")).toEqual([day]);
      expect(chips(list.el).map((x) => x.textContent)).toEqual([t("period.schedule")]);
      expect(list.el.one("hueke-todo-open").textContent).toContain("1,200");
      list.button(RECORD).fire("click");
      expect(list.popups).toEqual([
        {
          kind: "form",
          seed: { mode: "edit", id: `power/${day.slice(0, 7)}`, planned: day },
        },
      ]);
      expect(list.written).toEqual([]);
    });

    it("opens the page of its rule", () => {
      const list = opened(ledger(`${DECLARATIONS}${power(" !", today())}`));
      list.el.one("hueke-todo-open").fire("click");
      expect(list.opened).toEqual([{ tab: "planning", rule: "power" }]);
    });

    it("says that one posts itself, with nothing to press", () => {
      const list = opened(ledger(`${DECLARATIONS}${power("", addDays(today(), 2))}`));
      expect(list.el.one("hueke-todo-note").textContent).toContain(t("period.posted"));
      expect(chips(list.el)[0]?.classList.contains("is-posted")).toBe(true);
      expect(list.el.one("hueke-todo-line").classList.contains("is-quiet")).toBe(true);
      expect(texts(list.el, "hueke-error")).toEqual([]);
      expect(list.el.tags("button")).toEqual([]);
    });

    it("shows what is paid in all for a plan", () => {
      const list = opened(
        ledger(`${DECLARATIONS}
account Liabilities:Loan

installment %phone ! "Phone"
    principal 1200 NTD
    count 12
    method zero-rate
    fee 50 NTD
    from ${addDays(today(), 2)}
    every 1 month
    Liabilities:Loan   amount
    Expenses:Other     fee
    Assets:Cash
`),
      );
      expect(chips(list.el).map((x) => x.textContent)).toEqual([t("period.installment")]);
      expect(list.el.one("hueke-todo-open").textContent).toContain("150");
      expect(list.button(RECORD)).toBeDefined();
    });

    it("marks a planned transaction written for a period, which still says it occurred", () => {
      const day = today();
      const list = opened(
        ledger(`${DECLARATIONS}${power(" !", day)}
${day} ! %power/${day.slice(0, 7)} "Paying late"
`),
      );
      expect(texts(list.el, "hueke-todo-title")).toEqual(["Paying late"]);
      expect(chips(list.el).map((x) => x.textContent)).toEqual([t("period.schedule")]);
      expect(list.button(OCCURRED)).toBeDefined();
    });
  });
});

describe("CalendarTab", () => {
  const month = `${DECLARATIONS}
2020-10-14 * "Lunch" @NAT #trip
    Expenses:Food     100 NTD
    Assets:Cash      -100 NTD

2020-10-14 ! "Rent"
    Expenses:Rent    9000 NTD
    Assets:Cash     -9000 NTD
`;
  const at = (week: boolean): CalendarTab => {
    const tab = new CalendarTab();
    tab.restore({ month: "2020-10", day: "2020-10-14", order: "asc", week });
    return tab;
  };
  const rows = (el: FakeElement): number => el.one("hueke-calendar").tags("tr").length - 1;

  it("folds to the chosen day's week, and unfolds to the month", () => {
    const tab = at(false);
    const page = drawn(tab, ledger(month));
    expect(rows(page.el)).toBe(5);
    page.button(t("calendar.fold")).fire("click");
    expect(rows(page.el)).toBe(1);
    expect(tab.save()).toMatchObject({ month: "2020-10", day: "2020-10-14", week: true });
    page.button(t("calendar.unfold")).fire("click");
    expect(rows(page.el)).toBe(5);
  });

  it("moves the chosen day by a week while folded, the month with it", () => {
    const tab = at(true);
    const { c } = contextOf(ledger(month));
    const slots = [0, 1, 2, 3, 4].map(() => surface());
    const [left, title, right, below, filters] = slots;
    if (!left || !title || !right || !below || !filters) throw new Error("no slots");
    tab.header(c, {
      left: left.html,
      title: title.html,
      right: right.html,
      below: below.html,
      filters: filters.html,
    });
    const next = right.el
      .tags("button")
      .find((b) => b.getAttribute("aria-label") === t("calendar.nextWeek"));
    next?.fire("click");
    expect(tab.save()).toMatchObject({ month: "2020-10", day: "2020-10-21" });
    next?.fire("click");
    next?.fire("click");
    expect(tab.save()).toMatchObject({ month: "2020-11", day: "2020-11-04" });
  });

  it("marks the state of a planned transaction's card only, and shows a card's tags", () => {
    const { el } = drawn(at(false), ledger(month));
    const cards = el.all("hueke-card");
    const card = (name: string): FakeElement => {
      const found = cards.find((x) => x.one("hueke-card-title").textContent === name);
      if (!found) throw new Error(`no card ${name}`);
      return found;
    };
    expect(card("Rent").all("hueke-status-icon")).toHaveLength(1);
    expect(card("Lunch").all("hueke-status-icon")).toHaveLength(0);
    expect(card("Lunch").textContent).toContain("#trip");
  });
});

describe("CalendarTab grid", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const cellOf = (el: FakeElement, day: string): FakeElement => {
    const cell = el
      .tags("td")
      .find((td) => td.one("hueke-day").textContent === day && !td.matches(".hueke-outside"));
    if (!cell) throw new Error(`no day ${day}`);
    return cell;
  };

  it("starts on today where the ledger is, not on the device's", () => {
    // Already the 21st in Taipei, where the device is, and still the 20th in New York.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-21T08:00:00+08:00") });
    const calendar = new CalendarTab();
    const { el } = drawn(calendar, ledger("option timezone America/New_York\n"));
    expect(calendar.save()).toMatchObject({ month: "2026-10", day: "2026-10-20" });
    expect(cellOf(el, "20").getAttribute("aria-current")).toBe("date");
  });

  it("moves between the days with the arrow keys, and chooses one with Enter", () => {
    const calendar = new CalendarTab();
    calendar.restore({ month: "2026-10", day: "2026-10-14", order: "asc", week: false });
    const view = drawn(calendar, ledger(DECLARATIONS));
    const focused = (): FakeElement | null => view.el.ownerDocument.activeElement;
    expect(view.el.tags("td").filter((td) => td.getAttribute("tabindex") === "0")).toEqual([
      cellOf(view.el, "14"),
    ]);
    cellOf(view.el, "14").fire("keydown", { key: "ArrowDown" });
    expect(focused()).toBe(cellOf(view.el, "21"));
    focused()?.fire("keydown", { key: "ArrowLeft" });
    expect(focused()).toBe(cellOf(view.el, "20"));
    focused()?.fire("keydown", { key: "Enter" });
    expect(calendar.save().day).toBe("2026-10-20");
    // Drawn again, the focus is on the day chosen.
    expect(focused()).toBe(cellOf(view.el, "20"));
  });
});
