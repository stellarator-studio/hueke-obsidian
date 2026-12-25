import { describe, expect, it, vi } from "vitest";
import type { Dialog, Host, MenuItem } from "../../srcs/ui/host";
import { ledgerOption, problemText } from "../../srcs/ui/panel";
import { DEFAULT_LEDGER_SETTINGS } from "../../srcs/ui/settings";
import { LedgerStore, type LedgerEntry } from "../../srcs/ledger/store";
import { CatalogView, searchEntries, type Entry } from "../../srcs/ui/views/catalog";
import { LedgerManager } from "../../srcs/ui/views/manage-ledgers";
import { LedgerPage, pageState, savedLedger } from "../../srcs/ui/views/page";
import {
  accountLink,
  balanceRecordsLink,
  calendarLink,
  commodityLink,
  entityLink,
  postingLink,
  reconcileLink,
  statementLink,
  tagLink,
} from "../../srcs/ui/host";
import { NO_FILTERS } from "../../srcs/ledger/filters";
import { today } from "../../srcs/ledger/calendar";
import { t } from "../../srcs/i18n";
import { CalendarTab } from "../../srcs/ui/views/calendar";
import type { PageContext } from "../../srcs/ui/views/context";
import type { Place } from "../../srcs/ledger/place";
import {
  DECLARATIONS,
  ledger,
  focused,
  hostOf,
  memory,
  surface,
  typed,
  type FakeElement,
} from "../helpers";

/** The page with its choice of ledger reachable, and a history like a platform's. */
class Page extends LedgerPage {
  readonly back: Record<string, unknown>[] = [];

  constructor(host: Host) {
    super(host);
    this.onNavigate = (state) => {
      this.back.push(this.getState());
      this.setState(state);
    };
  }

  choose(root: string): void {
    this.ledgerChoice().choose(root);
  }

  goBack(): void {
    const state = this.back.pop();
    if (state) this.setState(state);
  }

  openTab(title: string): void {
    this.menu()
      .find((m) => m.title === title)
      ?.onClick();
  }

  settings(entry: LedgerEntry | undefined): readonly MenuItem[] {
    return this.settingsMenu(entry);
  }

  shown(): LedgerEntry | undefined {
    return this.entry();
  }
}

/** The header button every tab has; the calendar has ＋ before it. */
const COMMON = [{ title: "Hide amounts", icon: "eye", checked: false }];

describe("LedgerPanel ledger choice", () => {
  it("stays on the ledger chosen last when going back", () => {
    const page = new Page(hostOf());
    page.setState({ ledger: "a.hueke" });
    page.openTab("Overview");
    page.choose("b.hueke");
    page.goBack();
    expect(page.getState()).toMatchObject({ ledger: "b.hueke", tab: "calendar" });
  });

  it("still moves between tabs when going back after a choice", () => {
    const page = new Page(hostOf());
    page.setState({ ledger: "a.hueke" });
    page.choose("b.hueke");
    page.openTab("Overview");
    page.openTab("Query");
    page.goBack();
    expect(page.getState()).toMatchObject({ ledger: "b.hueke", tab: "flow" });
  });

  it("takes the ledger of a saved state when it opens", () => {
    const saved = new Page(hostOf());
    saved.setState({ ledger: "a.hueke" });
    saved.choose("b.hueke");
    const page = new Page(hostOf());
    page.setState(saved.getState());
    expect(page.getState()).toMatchObject({ ledger: "b.hueke" });
  });

  it("has no ledger until one is opened, then opens new pages on the last one", () => {
    const host = hostOf();
    // Those shown before are no choice of what to open.
    void host.update({ recentLedgers: ["old.hueke"] }, false);
    expect(new Page(host).getState()).toMatchObject({ ledger: "" });
    const page = new Page(host);
    page.choose("a.hueke");
    expect(new Page(host).getState()).toMatchObject({ ledger: "a.hueke" });
    page.choose("b.hueke");
    const tab = new Page(host);
    tab.setState(pageState(undefined, { tab: "diagnostics" }));
    expect(tab.getState()).toMatchObject({ ledger: "b.hueke", tab: "diagnostics" });
    // Opened from its file, also in a page already there.
    tab.setState({ ...tab.getState(), ...pageState("c.hueke") });
    expect(tab.getState()).toMatchObject({ ledger: "c.hueke", tab: "diagnostics" });
    expect(new Page(host).getState()).toMatchObject({ ledger: "c.hueke" });
  });

  it("opens new pages on none once the last ledger is hidden, not on one before it", async () => {
    const files = { "a.hueke": "", "b.hueke": "" };
    const store = new LedgerStore(memory(files), () => DEFAULT_LEDGER_SETTINGS);
    await store.reload();
    const host = hostOf({ store });
    const page = new Page(host);
    page.choose("a.hueke");
    page.choose("b.hueke");
    const { el, html } = surface();
    new LedgerManager(host, {
      shown: () => page.shownRoot(),
      choose: () => undefined,
      hidden: () => {
        page.choose("");
      },
    }).draw(html);
    const input = el
      .tags("input")
      .find((x) => x.getAttribute("aria-label")?.endsWith("b.hueke") === true);
    if (!input) throw new Error("no switch");
    input.checked = false;
    input.fire("change");
    expect(host.settings()).toMatchObject({ hiddenLedgers: ["b.hueke"], lastLedger: "" });
    expect(new Page(host).getState()).toMatchObject({ ledger: "" });
  });

  it("keeps a saved page's own ledger, which is not opened anew", () => {
    const saved = new Page(hostOf());
    saved.choose("a.hueke");
    const host = hostOf();
    new Page(host).choose("b.hueke");
    const page = new Page(host);
    page.setState(saved.getState());
    expect(page.getState()).toMatchObject({ ledger: "a.hueke" });
    expect(host.settings()).toMatchObject({ lastLedger: "b.hueke", recentLedgers: ["b.hueke"] });
    // The page only showed the last one: saved, it follows what is the last when it is back.
    const followed = new Page(host).getState();
    new Page(host).choose("c.hueke");
    const back = new Page(host);
    back.setState(followed);
    expect(back.getState()).toMatchObject({ ledger: "c.hueke" });
    expect(savedLedger(followed, host.settings())).toBe("c.hueke");
    expect(savedLedger(saved.getState(), host.settings())).toBe("a.hueke");
    // Chosen again in the page, the ledger it started on is its own.
    back.choose("c.hueke");
    new Page(host).choose("d.hueke");
    expect(savedLedger(back.getState(), host.settings())).toBe("c.hueke");
  });

  it("keeps the ledger chosen in an open page when opened at a tab without a ledger", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke"));
    page.choose("b.hueke");
    expect(pageState(undefined)).not.toHaveProperty("ledger");
    // The state is merged into the open page's, as the platform does.
    page.setState({ ...page.getState(), ...pageState(undefined, { tab: "diagnostics" }) });
    expect(page.getState()).toMatchObject({ ledger: "b.hueke", tab: "diagnostics" });
  });

  it("names a ledger with how many transactions and files it has", async () => {
    const store = new LedgerStore(
      memory({
        "main.hueke": `${DECLARATIONS}include trip.hueke\n`,
        "trip.hueke": `2026-10-01 * "Lunch"
    Expenses:Food  120 NTD
    Assets:Cash

2026-10-02 * "Dinner"
    Expenses:Food  300 NTD
    Assets:Cash
`,
      }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    // Known from parsing: the ledger is not loaded.
    expect(store.ledgers.size).toBe(0);
    const found = store.roots.get("main.hueke");
    if (!found) throw new Error("no root");
    expect(ledgerOption(found)).toEqual({
      root: "main.hueke",
      text: "main.hueke",
      note: "2 transactions · 2 files",
    });
  });

  it("shows the ledger to show only once it is loaded, asking the store for it", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS, "b.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    page.setState(pageState("b.hueke"));
    expect(page.shown()).toBeUndefined();
    expect(store.loading("b.hueke")).toBe(false);
    store.want("b.hueke");
    await vi.waitFor(() => {
      expect(store.ledgers.has("b.hueke")).toBe(true);
    });
    expect(page.shown()).toBe(store.ledgers.get("b.hueke"));
    expect(page.shown()?.root).toBe("b.hueke");
    expect(store.ledgers.has("a.hueke")).toBe(false);
  });
});

describe("LedgerPage query views", () => {
  it("switches a primary tag back from its timeline to its summary", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "query" });
    const summary = page.getState();
    expect(summary).toMatchObject({ query: { view: "summary" } });
    page.setState({ ...summary, query: { view: "timeline" } });
    expect(page.getState()).toMatchObject({ query: { view: "timeline" } });
    // The page keeps what a new state leaves out, so the summary must be in the state saved.
    page.setState(summary);
    expect(page.getState()).toMatchObject({ query: { view: "summary" } });
  });

  it("opens a new query on its summary and its donuts' own side", () => {
    const page = new Page(hostOf());
    page.setState(pageState(undefined, tagLink("trip")));
    page.setState({ ...page.getState(), query: { view: "timeline", side: "income" } });
    page.setState({ ...page.getState(), ...pageState(undefined, tagLink("food")) });
    expect(page.getState()).toMatchObject({ query: { view: "summary", side: "" } });
  });

  it("goes back to the commodity the overview chose by itself", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "flow" });
    const before = page.getState();
    expect(before).toMatchObject({ flow: { commodity: "" } });
    page.setState({ ...before, flow: { commodity: "USD" } });
    page.setState(before);
    expect(page.getState()).toMatchObject({ flow: { commodity: "" } });
  });

  it("scrolls nowhere on a link to an account without a record", () => {
    const page = new Page(hostOf());
    page.setState(pageState(undefined, postingLink("Assets", NO_FILTERS, "t_lunch.1")));
    expect(page.getState()).toMatchObject({ account: { focus: { posting: "t_lunch.1" } } });
    page.setState({ ...page.getState(), ...pageState(undefined, accountLink("Bank")) });
    expect(page.getState()).toMatchObject({ account: { account: "Bank", focus: null } });
  });

  it("opens a statement in the reconcile tab, as of today", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "reconcile", reconcile: { at: "2026-01-31" } });
    page.setState({
      ...page.getState(),
      ...pageState(undefined, statementLink("Liabilities:CreditCard", "2026-10")),
    });
    expect(page.getState()).toMatchObject({
      tab: "reconcile",
      reconcile: {
        account: "Liabilities:CreditCard",
        statement: "2026-10",
        statementOf: "Liabilities:CreditCard",
        commodity: "",
        at: "",
      },
    });
    // A statement to come opens as of a day in its period.
    page.setState({
      ...page.getState(),
      ...pageState(undefined, statementLink("Liabilities:CreditCard", "2026-12", "2026-12-25")),
    });
    expect(page.getState()).toMatchObject({
      reconcile: { statement: "2026-12", at: "2026-12-25" },
    });
  });
});

describe("LedgerPage menus", () => {
  const entries = (page: Page): string[] =>
    page.titleMenu().map((m) => `${m.group ?? "-"} / ${m.title}${m.checked ? " ✓" : ""}`);

  it("lists the tabs from the title: those of the day's work, then those to look things up", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke"));
    expect(entries(page)).toEqual([
      "ledger / Calendar ✓",
      "ledger / Reconcile",
      "ledger / Overview",
      "ledger / Planning",
      "lookup / Account",
      "lookup / Query",
    ]);
  });

  it("stays on its tab for a state saved on a tab that is now a dialog", () => {
    const page = new Page(hostOf());
    page.setState({
      ledger: "a.hueke",
      tab: "transaction",
      transaction: { id: "t_lunch" },
    });
    expect(entries(page)[0]).toBe("ledger / Calendar ✓");
    expect(entries(page)).toHaveLength(6);
  });

  it("lists the tabs in its own menu too, with the catalog and what adds to the ledger", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke"));
    expect(
      page.menu().map((m) => `${m.group ?? "-"} / ${m.title}${m.checked ? " ✓" : ""}`),
    ).toEqual([
      "ledger / Calendar ✓",
      "ledger / Reconcile",
      "ledger / Overview",
      "ledger / Planning",
      "lookup / Account",
      "lookup / Query",
      "lookup / Catalog",
      "lookup / New transaction",
      "lookup / New account",
    ]);
    expect(page.menu().find((m) => m.title === "Catalog")?.icon).toBe("library");
    expect(page.actions().map((a) => a.icon)).not.toContain("library");
  });

  it("puts what the page does first in its menu on a phone, with hiding amounts", () => {
    const host = hostOf({ phone: true });
    const page = new Page(host);
    page.setState(pageState("a.hueke"));
    expect(page.menu().map((m) => `${m.group ?? "-"} / ${m.title}`)).toEqual([
      "action / New transaction",
      "action / New account",
      "action / Hide amounts",
      "ledger / Calendar",
      "ledger / Reconcile",
      "ledger / Overview",
      "ledger / Planning",
      "lookup / Account",
      "lookup / Query",
      "lookup / Catalog",
    ]);
    const hide = (): MenuItem | undefined => page.menu().find((m) => m.title === "Hide amounts");
    expect(hide()).toMatchObject({ icon: "eye", checked: false });
    hide()?.onClick();
    expect(host.settings().hideAmounts).toBe(true);
    expect(hide()).toMatchObject({ icon: "eye-off", checked: true });
  });

  it("opens the platform's catalog from its menu", () => {
    const opened: string[] = [];
    const page = new Page({
      ...hostOf(),
      openCatalog: () => opened.push("catalog"),
    });
    page.openTab("Catalog");
    expect(opened).toEqual(["catalog"]);
  });

  it("has no ledger settings in its settings menu while the ledger shown is not loaded", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS, "b.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    page.setState(pageState("b.hueke"));
    const menu = page.settings(undefined);
    expect(menu.map((m) => [m.group, m.title, m.checked])).toEqual([
      ["ledgers", "b.hueke", true],
      ["ledgers", "a.hueke", false],
      ["ledgers", "New ledger", false],
      ["ledgers", "Manage ledgers", false],
      ["display", "Order", false],
      ["display", "Decimals / Fractions", false],
      ["display", "Settings…", false],
      ["diagnostics", "Reload ledgers", false],
    ]);
  });

  it("lists the ledgers, how the page shows and the ledger's settings in its settings menu", async () => {
    const opened: string[] = [];
    const store = new LedgerStore(
      memory({
        "main.hueke": `${DECLARATIONS}2026-10-01 * "Lunch"\n    Expenses:Food  120 NTD\n    Assets:Cash\n`,
      }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    store.want("main.hueke");
    await store.reload();
    const page = new Page({
      ...hostOf({ store }),
      activeRoot: () => "main.hueke",
      openSettings: () => opened.push("settings"),
    });
    const entry = store.ledgers.get("main.hueke");
    if (!entry) throw new Error("no ledger");
    const menu = page.settings(entry);
    expect(menu.map((m) => [m.group, m.title, m.note ?? "", m.inline === true, m.checked])).toEqual(
      [
        ["ledgers", "main.hueke", "1 transactions · 1 files", false, true],
        ["ledgers", "New ledger", "", false, false],
        ["ledgers", "Manage ledgers", "", false, false],
        ["display", "Order", "Oldest first", true, false],
        ["display", "Decimals / Fractions", "333.33", true, false],
        ["display", "Settings…", "", false, false],
        ["ledger", "Ledger settings…", "Asia/Taipei · First day of the week: Monday", false, false],
        ["diagnostics", "Diagnostics", "0 errors · 0 warnings", true, false],
        ["diagnostics", "Reload ledgers", "", false, false],
      ],
    );
    menu.find((m) => m.title === "Settings…")?.onClick();
    expect(opened).toEqual(["settings"]);
  });

  it("lists the three ledgers shown last in its settings menu, and how many more there are", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": "", "b.hueke": "", "c.hueke": "", "d.hueke": "", "e.hueke": "" }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    const listed = () =>
      page
        .settings(undefined)
        .filter((m) => m.title.endsWith(".hueke") || m.title === "Manage ledgers")
        .map((m) => (m.title === "Manage ledgers" ? m.note : m.title));
    // None shown yet: by path.
    expect(listed()).toEqual(["a.hueke", "b.hueke", "c.hueke", "2 more"]);
    page.choose("e.hueke");
    page.setState(pageState("d.hueke"));
    expect(listed()).toEqual(["d.hueke", "e.hueke", "a.hueke", "2 more"]);
    page.choose("e.hueke");
    expect(listed()).toEqual(["e.hueke", "d.hueke", "a.hueke", "2 more"]);
  });

  it("lists no hidden ledger to choose, unless it is the one shown", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": "", "b.hueke": "", "c.hueke": "" }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const settings = { ...DEFAULT_LEDGER_SETTINGS, hiddenLedgers: ["b.hueke", "c.hueke"] };
    const page = new Page({ ...hostOf({ store }), settings: () => settings });
    const listed = (): string[] =>
      page
        .settings(undefined)
        .filter((m) => m.title.endsWith(".hueke"))
        .map((m) => m.title);
    expect(listed()).toEqual(["a.hueke"]);
    expect(page.shownRoot()).toBeUndefined();
    page.choose("b.hueke");
    expect(listed()).toEqual(["b.hueke", "a.hueke"]);
  });

  it("names the tab after the page, as a path", () => {
    const page = new Page(hostOf());
    page.setState({ ledger: "a.hueke", tab: "query" });
    expect(page.title()).toBe("Query");
    expect(page.titlePath().map((p) => p.text)).toEqual(["Hueke ledger"]);
  });

  it("is the page that manages the ledgers while none is chosen", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "query" });
    expect(page.title()).toBe("Manage ledgers");
    expect(page.actions()).toEqual([]);
    expect(page.titleMenu().filter((m) => m.checked)).toEqual([]);
    page.choose("a.hueke");
    expect(page.title()).toBe("Query");
  });

  it("is that page too while the ledger chosen is not there, once the files are read", async () => {
    const files: Record<string, string> = { "a.hueke": "", "b.hueke": "" };
    const store = new LedgerStore(memory(files), () => DEFAULT_LEDGER_SETTINGS);
    const page = new Page(hostOf({ store }));
    page.setState(pageState("gone.hueke"));
    expect(page.title()).toBe("Calendar");
    await store.reload();
    expect(page.title()).toBe("Manage ledgers");
    expect(page.actions()).toEqual([]);
    page.choose("a.hueke");
    expect(page.title()).toBe("Calendar");
  });

  it("stays on its ledger when the file is renamed, also when going back", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke"));
    page.openTab("Query");
    expect(page.renamed("b.hueke", "c.hueke")).toBe(false);
    expect(page.renamed("a.hueke", "Finance/a.hueke")).toBe(true);
    expect(page.getState()).toMatchObject({ ledger: "Finance/a.hueke", tab: "query" });
    page.goBack();
    expect(page.getState()).toMatchObject({ ledger: "Finance/a.hueke", tab: "calendar" });
  });

  it("manages the ledgers from its settings menu, until going back, a tab or a ledger", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": "", "b.hueke": "" }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    page.setState(pageState("a.hueke", { tab: "query" }));
    const pick = (title: string): void => {
      page
        .settings(undefined)
        .find((m) => m.title === title)
        ?.onClick();
    };
    const manage = (): void => {
      pick("Manage ledgers");
      expect(page.title()).toBe("Manage ledgers");
      expect(page.actions()).toEqual([]);
      expect(page.getState()).toMatchObject({ ledger: "a.hueke", managing: true });
    };
    manage();
    page.goBack();
    expect(page.title()).toBe("Query");
    expect(page.getState()).not.toHaveProperty("managing");
    manage();
    // The tab it was on, too.
    page.openTab("Query");
    expect(page.title()).toBe("Query");
    manage();
    pick("b.hueke");
    expect(page.title()).toBe("Query");
    expect(page.getState()).toMatchObject({ ledger: "b.hueke" });
  });

  it("has a filter button on the tabs with conditions, marked while one is set", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", { tab: "diagnostics" }));
    expect(page.actions()).toMatchObject(COMMON);
    // The reconciliation has them for its obligations alone.
    page.setState(pageState("a.hueke", { tab: "reconcile", view: "obligations" }));
    expect(page.actions()).toMatchObject([
      ...COMMON,
      { title: "Filter", icon: "filter", checked: false },
    ]);
    page.setState(pageState("a.hueke", reconcileLink("")));
    expect(page.actions()).toMatchObject(COMMON);
    page.setState(
      pageState("a.hueke", { tab: "query", filters: { ...NO_FILTERS, commodity: "USD" } }),
    );
    expect(page.actions()).toMatchObject([...COMMON, { title: "Filter", checked: true }]);
    // The overview has no conditions: its commodity is a menu of its own.
    page.setState(pageState("a.hueke", { tab: "flow" }));
    expect(page.actions()).toMatchObject(COMMON);
    // A state saved on the balances overview, now gone, opens the balances at the account tab's
    // top, which has no dates to sort.
    page.setState(pageState("a.hueke", accountLink("Assets")));
    page.setState({ ...pageState("a.hueke"), tab: "balances" });
    expect(page.getState()).toMatchObject({ tab: "account", account: { account: "" } });
    expect(page.actions().map((a) => a.title)).toEqual(["Hide amounts", "Filter"]);
  });

  it("orders the header buttons: ＋ on the calendar alone, the amounts, the filter", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", calendarLink("2025-03-30")));
    expect(page.actions().map((a) => a.icon)).toEqual(["plus", "eye"]);
    page.setState(pageState("a.hueke", { tab: "query" }));
    expect(page.actions().map((a) => a.icon)).toEqual(["eye", "filter"]);
    page.setState(pageState("a.hueke", accountLink("Assets")));
    expect(page.actions().map((a) => a.icon)).toEqual(["eye", "filter"]);
  });

  it("moves the calendar from its pinned bar: ‹, today and ›, today hidden on today", () => {
    const calendar = new CalendarTab();
    let redraws = 0;
    const c = {
      ledger: ledger(DECLARATIONS),
      redraw: () => {
        redraws++;
      },
    } as unknown as PageContext;
    /** The pinned bar as drawn now: the slots' buttons, by label. */
    const draw = () => {
      const [left, title, right, below, filters] = [0, 1, 2, 3, 4].map(() => surface());
      if (!left || !title || !right || !below || !filters) throw new Error("no slots");
      calendar.header(c, {
        left: left.html,
        title: title.html,
        right: right.html,
        below: below.html,
        filters: filters.html,
      });
      const label = (b: FakeElement): string => b.getAttribute("aria-label") ?? "";
      return {
        left: left.el.tags("button").map(label),
        title: title.el.tags("button").map((b) => b.textContent),
        right: right.el.tags("button").map(label),
        today: right.el.one("hueke-today-button"),
        press: (name: string): void => {
          [...left.el.tags("button"), ...right.el.tags("button")]
            .find((b) => label(b) === name)
            ?.fire("click");
        },
      };
    };
    calendar.restore({ month: "2025-03", day: "2025-03-30", order: "asc", week: false });
    const bar = draw();
    expect(bar.left).toEqual(["Previous month"]);
    expect(bar.title).toEqual([t("calendar.month", { year: "2025", month: "3" })]);
    expect(bar.right).toEqual(["Today", "Next month"]);
    expect(bar.today.classList.contains("is-hidden")).toBe(false);
    bar.press("Previous month");
    expect(calendar.save()).toMatchObject({ month: "2025-02", day: "2025-03-30" });
    bar.press("Next month");
    bar.press("Next month");
    expect(calendar.save()).toMatchObject({ month: "2025-04", day: "2025-03-30" });
    bar.press("Today");
    expect(calendar.save()).toMatchObject({ month: today().slice(0, 7), day: today() });
    expect(redraws).toBe(4);
    const now = draw().today;
    expect(now.classList.contains("is-hidden")).toBe(true);
    expect(now.disabled).toBe(true);
  });

  it("has the filter alone in the header on a phone", () => {
    const page = new Page(hostOf({ phone: true }));
    page.setState(pageState("a.hueke", calendarLink("2025-03-30")));
    expect(page.actions()).toEqual([]);
    page.setState(pageState("a.hueke", { tab: "query" }));
    expect(page.actions().map((a) => a.icon)).toEqual(["filter"]);
  });

  it("hides amounts from its header button, the eye shut and checked while hidden", () => {
    const host = hostOf();
    const page = new Page(host);
    page.setState(pageState("a.hueke"));
    const eye = (): MenuItem | undefined => page.actions().find((a) => a.title === "Hide amounts");
    expect(eye()).toMatchObject({ icon: "eye", checked: false });
    eye()?.onClick();
    expect(host.settings().hideAmounts).toBe(true);
    expect(eye()).toMatchObject({ icon: "eye-off", checked: true });
    eye()?.onClick();
    expect(host.settings().hideAmounts).toBe(false);
    expect(eye()).toMatchObject({ icon: "eye", checked: false });
  });

  it("follows hiding amounts when the setting is changed elsewhere", () => {
    const host = hostOf();
    const page = new Page(host);
    page.setState(pageState("a.hueke"));
    void host.update({ hideAmounts: true }, false);
    expect(page.actions().find((a) => a.title === "Hide amounts")).toMatchObject({
      icon: "eye-off",
      checked: true,
    });
  });

  it("opens the form of a new transaction, once the ledger is loaded", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const titles: string[] = [];
    const page = new Page({
      ...hostOf({ store }),
      openDialog: (dialog) => {
        titles.push(dialog.title);
        return () => undefined;
      },
    });
    page.setState(pageState("a.hueke", calendarLink("2026-10-20")));
    const add = (): void => {
      page
        .actions()
        .find((a) => a.title === "New transaction")
        ?.onClick();
    };
    add();
    expect(titles).toEqual([]);
    store.want("a.hueke");
    await vi.waitFor(() => {
      expect(page.shown()?.root).toBe("a.hueke");
    });
    add();
    expect(titles).toEqual(["New transaction"]);
  });

  it("adds to the ledger from its menu, on what the tab shows", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    store.want("a.hueke");
    await store.reload();
    const dialogs: Dialog[] = [];
    const page = new Page({
      ...hostOf({ store }),
      openDialog: (dialog) => {
        dialogs.push(dialog);
        return () => undefined;
      },
    });
    /** Picks an entry of the menu on a state: its form's title, texts and accounts of postings. */
    const add = (title: string, state: Parameters<typeof page.setState>[0]) => {
      page.setState(state);
      page
        .menu()
        .find((m) => m.title === title)
        ?.onClick();
      const [head, body] = [surface(), surface()];
      dialogs.at(-1)?.draw(body.html, head.html);
      return [
        head.el.textContent,
        // The day of a transaction, the name of an account.
        (body.el.all("hueke-date")[0] ?? body.el).tags("input")[0]?.value,
        ...body.el.all("hueke-form-account").map((x) => x.textContent),
      ];
    };
    page.setState(pageState("a.hueke", calendarLink("2025-03-30")));
    await vi.waitFor(() => {
      expect(page.shown()?.root).toBe("a.hueke");
    });
    const onDay = pageState("a.hueke", calendarLink("2025-03-30"));
    const onAccount = pageState("a.hueke", accountLink("Assets:Cash"));
    const onQuery = pageState("a.hueke", { tab: "query" });
    const blank = "+ Account";
    expect(add("New transaction", onDay)).toEqual([
      "Transaction |(New transaction)",
      "2025-03-30",
      blank,
      blank,
    ]);
    expect(add("New transaction", onAccount)).toEqual([
      "Transaction |(New transaction)",
      today(),
      "Assets:Cash",
      blank,
    ]);
    expect(add("New transaction", onQuery)).toEqual([
      "Transaction |(New transaction)",
      today(),
      blank,
      blank,
    ]);
    /** Picks "New account" on a state: its form's title, the parent chosen and the name. */
    const account = (state: Parameters<typeof page.setState>[0]) => {
      page.setState(state);
      page
        .menu()
        .find((m) => m.title === "New account")
        ?.onClick();
      const [head, body] = [surface(), surface()];
      dialogs.at(-1)?.draw(body.html, head.html);
      return [
        head.el.textContent,
        body.el.all("hueke-chip-value").map((x) => x.textContent),
        body.el.one("hueke-form-name").value,
      ];
    };
    // Under the account the tab shows, the name left to type; else the parent is chosen first.
    expect(account(onAccount)).toEqual(["Account |(New account)", ["Assets:Cash×"], ""]);
    expect(account(onDay)).toEqual(["Account |(New account)", [], ""]);
    expect(dialogs).toHaveLength(5);
  });

  it("draws a popup's buttons where the platform has a place for them, else first in it", async () => {
    const store = new LedgerStore(
      memory({
        "a.hueke": `${DECLARATIONS}
2025-03-30 %t_taxi "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`,
      }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    store.want("a.hueke");
    await store.reload();
    const dialogs: Dialog[] = [];
    const page = new Page({
      ...hostOf({ store }),
      openDialog: (dialog) => {
        dialogs.push(dialog);
        return () => undefined;
      },
    });
    page.setState(pageState("a.hueke", calendarLink("2025-03-30")));
    await vi.waitFor(() => {
      expect(page.shown()?.root).toBe("a.hueke");
    });
    page.popup({ kind: "transaction", id: "t_taxi" });
    const [dialog] = dialogs;
    const buttons = (el: FakeElement): (string | null)[] =>
      el.tags("button").map((b) => b.getAttribute("aria-label"));
    const all = ["form.edit", "transaction.mark", "transaction.more"] as const;

    const [body, title, place] = [surface(), surface(), surface()];
    dialog?.draw(body.html, title.html, place.html);
    expect(buttons(place.el)).toEqual(all.map((key) => t(key)));
    expect(buttons(body.el)).toEqual([]);
    expect(title.el.textContent).toBe("Transaction");

    const alone = surface();
    dialog?.draw(alone.html, surface().html);
    expect(alone.el.firstElementChild?.className).toBe("hueke-dialog-tools");
    expect(buttons(alone.el.one("hueke-dialog-tools"))).toEqual(all.map((key) => t(key)));
  });

  it("opens the calendar on a day, in its month, keeping its order", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", calendarLink("2025-03-30")));
    expect(page.getState()).toMatchObject({
      tab: "calendar",
      calendar: { month: "2025-03", day: "2025-03-30", order: "asc" },
    });
  });

  it("switches the order of dates from the settings menu, on the tabs with a timeline", () => {
    const page = new Page(hostOf());
    const order = (): MenuItem | undefined =>
      page.settings(undefined).find((m) => m.title === "Order");
    // The calendar's day lists the earliest first.
    expect(order()?.note).toBe("Oldest first");
    page.setState(pageState("a.hueke", accountLink("Assets")));
    expect(order()).toMatchObject({ note: "Newest first", icon: "arrow-down-wide-narrow" });
    order()?.onClick();
    expect(order()).toMatchObject({ note: "Oldest first", icon: "arrow-up-narrow-wide" });
    page.setState(pageState("a.hueke", { tab: "diagnostics" }));
    expect(order()).toBeUndefined();
  });

  it("has no hide amounts in its settings menu", () => {
    const page = new Page(hostOf());
    expect(page.settings(undefined).map((m) => m.title)).not.toContain("Hide amounts");
  });

  it("switches decimals and fractions from the settings menu, naming the one used", () => {
    const host = hostOf();
    const page = new Page(host);
    const item = (): MenuItem | undefined =>
      page.settings(undefined).find((m) => m.title === "Decimals / Fractions");
    expect(item()).toMatchObject({ note: "333.33", checked: false });
    item()?.onClick();
    expect(host.settings().fractions).toBe(true);
    expect(item()?.note).toBe("333 1/3");
  });

  it("opens the settings menu from the page's name in the title path, with Hueke's icon", () => {
    const page = new Page(hostOf());
    const [part] = page.titlePath();
    expect(part).toMatchObject({ text: "Hueke ledger", icon: "hueke" });
    expect(part?.menu?.().map((m) => m.title)).toContain("Settings…");
  });

  it("clears every tab's conditions and keeps the tab when another ledger is chosen", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS, "b.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    page.setState(pageState("a.hueke", entityLink("NAT")));
    page
      .settings(undefined)
      .find((m) => m.title === "b.hueke")
      ?.onClick();
    expect(page.getState()).toMatchObject({
      ledger: "b.hueke",
      tab: "query",
      query: { filters: { who: "" } },
    });
  });
});

describe("CatalogView state", () => {
  it("keeps the kind listed with the entries toggled", () => {
    const view = new CatalogView(hostOf());
    view.setState({ toggled: ["scope:tag"], kind: "tags" });
    expect(view.getState()).toMatchObject({ toggled: ["scope:tag"], kind: "tags" });
  });

  it("lists accounts at first, and keeps the kind when a saved one is unknown", () => {
    const view = new CatalogView(hostOf());
    view.setState({});
    expect(view.getState()).toMatchObject({ kind: "accounts" });
    view.setState({ kind: "entities" });
    view.setState({ kind: "nothing" });
    expect(view.getState()).toMatchObject({ kind: "entities" });
  });
});

describe("CatalogView accounts", () => {
  it("lists an account by its display name, with its written name beside it", async () => {
    const files = {
      "main.hueke": `${DECLARATIONS}account Assets:Bank
    display-name Cathay

account Assets:Purse
    display-name Purse
`,
    };
    const store = new LedgerStore(memory(files), () => DEFAULT_LEDGER_SETTINGS);
    await store.reload();
    const view = new CatalogView(hostOf({ store, activeRoot: () => "main.hueke" }));
    const { el, html } = surface();
    view.mount(html);
    await vi.waitFor(() => {
      expect(el.one("hueke-catalog-ledger").textContent).toBe("main.hueke");
    });
    const all = el.all("hueke-tree-row");
    // Before the accounts, a new one.
    expect(all[0]?.textContent).toBe(t("accountForm.new"));
    const rows = all
      .slice(1)
      .map((row) => [
        row.one("hueke-tree-name").textContent,
        row.one("hueke-tree-name").getAttribute("title"),
        row.all("hueke-catalog-aside")[0]?.textContent,
      ]);
    expect(rows).toContainEqual(["Cathay", "Assets:Bank · Cathay", "Bank"]);
    expect(rows).toContainEqual(["Purse", "Assets:Purse · Purse", undefined]);
  });
});

describe("CatalogView declarations", () => {
  it.each([
    ["accounts", "accountForm.new", { kind: "accountForm", seed: {} }],
    ["entities", "declare.entity", { kind: "declareForm", seed: { kind: "entity" } }],
    ["commodities", "declare.commodity", { kind: "declareForm", seed: { kind: "commodity" } }],
    ["metadata", "declare.metadata", { kind: "declareForm", seed: { kind: "metadata" } }],
    ["files", undefined, undefined],
  ] as const)("offers a new one before the %s, except in a search", async (kind, text, link) => {
    const store = new LedgerStore(
      memory({ "main.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const opened: unknown[] = [];
    const view = new CatalogView(
      hostOf({
        store,
        activeRoot: () => "main.hueke",
        openPopup: (root, popup) => {
          opened.push([root, popup]);
        },
      }),
    );
    view.setState({ kind });
    const { el, html } = surface();
    view.mount(html);
    await vi.waitFor(() => {
      expect(el.one("hueke-catalog-ledger").textContent).toBe("main.hueke");
    });
    const added = (): FakeElement[] =>
      el.all("hueke-tree-row").filter((row) => text !== undefined && row.textContent === t(text));
    if (text === undefined) {
      expect(el.all("hueke-catalog-new")).toEqual([]);
      return;
    }
    expect(added()).toEqual([el.all("hueke-tree-row")[0]]);
    added()[0]?.click();
    expect(opened).toEqual([["main.hueke", link]]);
    el.all("clickable-icon")
      .find((b) => b.getAttribute("aria-label") === t("catalog.search.show"))
      ?.click();
    const input = el.one("hueke-catalog-search").tags("input")[0];
    if (!input) throw new Error("no search box");
    input.type("a");
    await typed();
    expect(added()).toEqual([]);
  });
});

describe("CatalogView text search", () => {
  const FILES = {
    "main.hueke": `${DECLARATIONS}include 2026.hueke

2026-10-11 * "Taxi"
    Expenses:Transport    300 NTD
    Assets:Cash
`,
    "2026.hueke": `2026-10-12 * "Lunch" ; taxi money
    Expenses:Food    180 NTD
    Assets:Cash
`,
  };

  /** The catalog on the ledger of `FILES`, mounted, and where it opened files. */
  async function mounted(): Promise<{ view: CatalogView; el: FakeElement; revealed: Place[] }> {
    const store = new LedgerStore(memory(FILES), () => DEFAULT_LEDGER_SETTINGS);
    await store.reload();
    const revealed: Place[] = [];
    const view = new CatalogView(
      hostOf({
        store,
        activeRoot: () => "main.hueke",
        reveal: (place) => {
          revealed.push(place);
        },
      }),
    );
    const { el, html } = surface();
    view.mount(html);
    // The ledger is read once a view asks for it.
    await vi.waitFor(() => {
      expect(el.one("hueke-catalog-ledger").textContent).toBe("main.hueke");
    });
    return { view, el, revealed };
  }
  /** Each row as it reads, the line rows after their numbers, with their matches in brackets. */
  const rows = (el: FakeElement): string[] =>
    el
      .one("hueke-catalog")
      .all("hueke-tree-row")
      .map((row) => {
        const name = row.one("hueke-tree-name");
        const text = name.children
          .map((c) => ("text" in c ? c.text : `[${c.textContent}]`))
          .join("");
        const lead = row.all("hueke-catalog-lead")[0]?.textContent;
        const aside = row.all("hueke-catalog-aside")[0]?.textContent;
        return [lead, text, aside].filter((x) => x !== undefined).join(" ");
      });

  it("finds the lines of the ledger's files, by file, and opens a file at its line", async () => {
    const { view, el, revealed } = await mounted();
    view.searchText();
    const input = el.one("hueke-catalog-search").tags("input")[0];
    if (!input) throw new Error("no search box");
    expect(focused(el)).toBe(input);
    expect(el.one("hueke-empty").textContent).toBe(t("catalog.text.hint"));

    input.type("TAXI");
    await typed();
    expect(rows(el)).toEqual([
      "main.hueke (1)",
      '16 2026-10-11 * "[Taxi]"',
      "2026.hueke (1)",
      '1 2026-10-12 * "Lunch" ; [taxi] money',
    ]);
    el.one("hueke-catalog").all("hueke-tree-row")[3]?.click();
    expect(revealed).toEqual([{ source: "2026.hueke", line: 1, column: 24 }]);
    expect(view.getState()).toMatchObject({ kind: "text" });
  });

  it("offers the text search from another kind's search, with the same search", async () => {
    const { view, el } = await mounted();
    el.all("nav-action-button").at(-1)?.click();
    el.one("hueke-catalog-search").tags("input")[0]?.type("lunch");
    await typed();
    expect(el.one("hueke-empty").textContent).toBe(t("catalog.search.none"));
    const offer = el.one("hueke-catalog-text-search");
    expect(offer.textContent).toBe(t("catalog.text.search", { query: "lunch" }));
    offer.click();
    expect(view.getState()).toMatchObject({ kind: "text" });
    expect(rows(el)).toEqual(["2026.hueke (1)", '1 2026-10-12 * "[Lunch]" ; taxi money']);
    expect(el.all("hueke-catalog-text-search")).toEqual([]);
  });
});

describe("CatalogView menu", () => {
  const FILES = {
    "main.hueke": `${DECLARATIONS}
2026-10-11 * "Taxi" #travel
    Expenses:Transport    300 NTD
    Assets:Cash
`,
  };
  const KINDS = [
    "Accounts",
    "Entities",
    "Tags",
    "Commodities",
    "Metadata",
    "Breakdown",
    "Files",
    "Text",
  ];

  /** The catalog mounted, on a platform with a sidebar's menu in a bar of its own or without. */
  async function mounted(sidebarMenu: boolean): Promise<{ view: CatalogView; el: FakeElement }> {
    const store = new LedgerStore(memory(FILES), () => DEFAULT_LEDGER_SETTINGS);
    await store.reload();
    const view = new CatalogView(hostOf({ store, sidebarMenu, activeRoot: () => "main.hueke" }));
    const { el, html } = surface();
    view.mount(html);
    // The ledger is read once a view asks for it.
    await vi.waitFor(() => {
      expect(el.one("hueke-catalog-ledger").textContent).toContain("main.hueke");
    });
    return { view, el };
  }
  const press = (view: CatalogView, title: string): void => {
    const item = view.menu().find((m) => m.title === title);
    if (!item) throw new Error(`no ${title} in the menu`);
    item.onClick();
  };
  const checked = (view: CatalogView): string[] =>
    view
      .menu()
      .filter((m) => m.checked)
      .map((m) => m.title);
  const names = (el: FakeElement): string[] =>
    el.all("hueke-tree-name").map((name) => name.textContent);

  it("has the kinds, then the search in a group of its own, in place of the buttons", async () => {
    const { view, el } = await mounted(true);
    expect(view.menu().map((m) => [m.title, m.group])).toEqual([
      ...KINDS.map((title) => [title, "kind"]),
      ["Show search", "search"],
    ]);
    expect(checked(view)).toEqual(["Accounts"]);
    expect(el.all("nav-action-button")).toEqual([]);
    expect(el.all("hueke-catalog-search")).toEqual([]);
  });

  it("is empty where the header has the buttons, and the ledger stands alone", async () => {
    const { view, el } = await mounted(false);
    expect(view.menu()).toEqual([]);
    expect(el.all("nav-action-button").map((b) => b.getAttribute("aria-label"))).toEqual([
      ...KINDS,
      "Show search",
    ]);
    expect(el.one("hueke-catalog-ledger").textContent).toBe("main.hueke");
  });

  it("lists the kind chosen, checks it and names it before the ledger", async () => {
    const { view, el } = await mounted(true);
    expect(el.one("hueke-catalog-ledger").textContent).toBe("Accounts · main.hueke");
    const saved = vi.fn();
    view.onStateChange = saved;
    press(view, "Tags");
    expect(checked(view)).toEqual(["Tags"]);
    expect(el.one("hueke-catalog-ledger").textContent).toBe("Tags · main.hueke");
    expect(names(el)).toEqual(["#travel"]);
    expect(view.getState()).toMatchObject({ kind: "tags" });
    expect(saved).toHaveBeenCalledOnce();
  });

  it("shows the search box with the cursor in it, and hides it with its search", async () => {
    const { view, el } = await mounted(true);
    const all = names(el);
    press(view, "Show search");
    const input = el.one("hueke-catalog-search").tags("input")[0];
    if (!input) throw new Error("no search box");
    expect(focused(el)).toBe(input);
    expect(checked(view)).toEqual(["Accounts", "Show search"]);

    input.type("no such account");
    await typed();
    expect(names(el)).toEqual([]);

    press(view, "Show search");
    expect(el.all("hueke-catalog-search")).toEqual([]);
    expect(checked(view)).toEqual(["Accounts"]);
    expect(names(el)).toEqual(all);
  });

  it("shows the search box for the text search, and keeps it for another kind", async () => {
    const { view, el } = await mounted(true);
    press(view, "Text");
    expect(focused(el)).toBe(el.one("hueke-catalog-search").tags("input")[0]);
    expect(checked(view)).toEqual(["Text", "Show search"]);
    press(view, "Accounts");
    expect(el.all("hueke-catalog-search")).toHaveLength(1);
    expect(checked(view)).toEqual(["Accounts", "Show search"]);
  });
});

describe("searchEntries", () => {
  const leaf = (key: string, label: string, title?: string): Entry => ({
    key,
    label,
    ...(title !== undefined && { title }),
  });
  const accounts: Entry[] = [
    {
      key: "Expenses",
      label: "Expenses",
      children: [
        { key: "Expenses:Food", label: "Food", children: [leaf("Expenses:Food:Lunch", "Lunch")] },
        leaf("Expenses:Rent", "Rent", "Expenses:Rent · Housing"),
      ],
    },
    leaf("Assets", "Assets"),
  ];
  const keys = (entries: readonly Entry[]): string[] =>
    entries.flatMap((e) => [e.key, ...keys(e.children ?? [])]);

  it("keeps a match with everything under it and the entries above it", () => {
    expect(keys(searchEntries(accounts, "food"))).toEqual([
      "Expenses",
      "Expenses:Food",
      "Expenses:Food:Lunch",
    ]);
  });

  it("matches the title too, ignoring case and spaces around the search", () => {
    expect(keys(searchEntries(accounts, "  HOUSING "))).toEqual(["Expenses", "Expenses:Rent"]);
  });

  it("matches the aliases, which are not shown", () => {
    const points: Entry = { ...leaf("PT", "Points", "PT"), aliases: ["★", "Stars"] };
    expect(keys(searchEntries([points, leaf("NTD", "NTD")], "star"))).toEqual(["PT"]);
  });

  it("keeps every entry for an empty search, and none when nothing matches", () => {
    expect(searchEntries(accounts, " ")).toEqual(accounts);
    expect(searchEntries(accounts, "travel")).toEqual([]);
  });
});

describe("LedgerPage links", () => {
  it("opens an account in the account tab, with the conditions it offers", () => {
    const page = new Page(hostOf());
    page.setState(
      pageState(
        "a.hueke",
        accountLink("Bank", { ...NO_FILTERS, period: "2026-10", breakdown: "Coffee" }),
      ),
    );
    expect(page.getState()).toMatchObject({
      ledger: "a.hueke",
      tab: "account",
      account: {
        account: "Bank",
        filters: { ...NO_FILTERS, period: "2026-10" },
        shown: 0,
      },
    });
  });

  it("opens the query with what the link sets, and no conditions left from before", () => {
    const page = new Page(hostOf());
    page.setState(
      pageState("a.hueke", { tab: "query", filters: { ...NO_FILTERS, accounts: "Bank" } }),
    );
    page.setState(pageState("a.hueke", entityLink("NAT")));
    expect(page.getState()).toMatchObject({
      tab: "query",
      query: { filters: { ...NO_FILTERS, who: "NAT" }, shown: 0 },
    });
  });

  it("opens the query with a commodity as its one condition", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", entityLink("NAT")));
    page.setState(pageState("a.hueke", commodityLink("TWSE:0050")));
    expect(page.getState()).toMatchObject({
      tab: "query",
      query: { filters: { ...NO_FILTERS, commodity: "TWSE:0050" }, shown: 0 },
    });
  });

  it("keeps the query's order of dates when a link sets its conditions", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", entityLink("NAT")));
    page
      .settings(undefined)
      .find((m) => m.title === "Order")
      ?.onClick();
    page.setState(pageState("a.hueke", entityLink("ATM")));
    expect(page.getState()).toMatchObject({ query: { order: "asc" } });
  });

  it("keeps a tab as it was left when the link names only the tab", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", entityLink("NAT")));
    page.setState(pageState("a.hueke", { tab: "calendar" }));
    page.setState(pageState("a.hueke", { tab: "query" }));
    expect(page.getState()).toMatchObject({ tab: "query", query: { filters: { who: "NAT" } } });
  });

  it("opens an account's reconciliation as of today, with its own order", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", accountLink("Bank", { ...NO_FILTERS, period: "2026-10" })));
    page.setState({ tab: "reconcile", reconcile: { at: "2026-01-31" } });
    page.setState(pageState("a.hueke", reconcileLink("Bank")));
    expect(page.getState()).toMatchObject({
      tab: "reconcile",
      reconcile: { account: "Bank", at: "" },
      account: { account: "Bank", filters: { period: "2026-10" } },
    });
    // The reconciliation lists the oldest first, and has no conditions: its date is a field of it.
    expect(page.actions().map((a) => [a.title, a.checked])).toEqual([["Hide amounts", false]]);
    expect(page.settings(undefined).find((m) => m.title === "Order")?.note).toBe("Oldest first");
  });

  it("opens the obligations in the reconcile tab, as of the date there, and an account from them", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", reconcileLink("Bank", "2026-10-31")));
    page.setState(pageState("a.hueke", { tab: "reconcile", view: "obligations" }));
    expect(page.getState()).toMatchObject({
      tab: "reconcile",
      reconcile: { view: "obligations", account: "", at: "2026-10-31" },
    });
    page.setState(pageState("a.hueke", reconcileLink("Bank")));
    expect(page.getState()).toMatchObject({
      reconcile: { view: "accounts", account: "Bank", at: "" },
    });
  });

  it("opens an account's Balance records at one, as of today or its day", () => {
    const page = new Page(hostOf());
    page.setState(pageState("a.hueke", calendarLink("2026-10-31")));
    page.setState({ tab: "reconcile", reconcile: { at: "2026-01-31" } });
    page.setState(pageState("a.hueke", balanceRecordsLink("Bank", 3)));
    expect(page.getState()).toMatchObject({
      tab: "reconcile",
      reconcile: { view: "balances", account: "Bank", at: "", focus: 3 },
    });
    page.setState(pageState("a.hueke", balanceRecordsLink("Bank", 4, "2099-01-31")));
    expect(page.getState()).toMatchObject({ reconcile: { at: "2099-01-31", focus: 4 } });
    // An account's reconciliation is the other view.
    page.setState(pageState("a.hueke", reconcileLink("Bank")));
    expect(page.getState()).toMatchObject({ reconcile: { view: "accounts", account: "Bank" } });
  });

  it("closes the panel of conditions when a step goes to the other view of the tab", async () => {
    const store = new LedgerStore(
      memory({ "a.hueke": DECLARATIONS }),
      () => DEFAULT_LEDGER_SETTINGS,
    );
    await store.reload();
    const page = new Page(hostOf({ store }));
    const { el, html } = surface();
    page.mount(html);
    const obligations = pageState("a.hueke", { tab: "reconcile", view: "obligations" });
    page.setState(obligations);
    // The ledger loads once the page asks for it.
    await vi.waitFor(() => {
      expect(el.all("hueke-tabs")).toHaveLength(1);
    });
    page
      .actions()
      .find((a) => a.icon === "filter")
      ?.onClick();
    expect(el.all("hueke-conditions")).toHaveLength(1);
    page.setState(pageState("a.hueke", reconcileLink("")));
    page.setState(obligations);
    expect(el.all("hueke-obligation-tree").length + el.all("hueke-empty").length).toBe(1);
    expect(el.all("hueke-conditions")).toEqual([]);
  });

  it("clears the obligations' conditions for another ledger, shown or not", () => {
    const page = new Page(hostOf());
    page.setState({
      ...pageState("a.hueke"),
      tab: "reconcile",
      reconcile: { obligations: { filters: { ...NO_FILTERS, who: "NAT" } } },
    });
    expect(page.getState()).toMatchObject({
      reconcile: { view: "accounts", obligations: { filters: { who: "NAT" } } },
    });
    page.chooseLedger("b.hueke");
    expect(page.getState()).toMatchObject({
      reconcile: { obligations: { filters: { who: "" } } },
    });
  });

  it("keeps only the conditions the query offers from a link", () => {
    const page = new Page(hostOf());
    page.setState(
      pageState("a.hueke", {
        tab: "query",
        filters: { ...NO_FILTERS, accounts: "Bank", commodity: "USD", names: true },
      }),
    );
    expect(page.getState()).toMatchObject({
      query: { filters: { ...NO_FILTERS, accounts: "Bank", commodity: "USD", names: true } },
    });
  });

  it("reads a tab's saved state back with defaults for what does not fit", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "account", account: { account: 3, shown: -3, order: 1 } });
    expect(page.getState()).toMatchObject({
      tab: "account",
      account: { account: "", shown: 0, order: "desc" },
    });
  });

  it("opens what was saved before tabs moved where it is now", () => {
    const opened = (state: Record<string, unknown>): Record<string, unknown> => {
      const page = new Page(hostOf());
      page.setState(state);
      return page.getState();
    };
    expect(opened({ tab: "reports", reports: { report: "Food" } })).toMatchObject({
      tab: "flow",
      flow: { view: "reports", reports: { report: "Food" } },
    });
    expect(opened({ tab: "balances" })).toMatchObject({ tab: "account", account: { account: "" } });
    expect(
      opened({
        tab: "account",
        account: {
          account: "Bank",
          mode: "reconcile",
          reconcile: { statement: "2026-10", statementOf: "Bank", filters: { at: "2026-10-31" } },
        },
      }),
    ).toMatchObject({
      tab: "reconcile",
      reconcile: { account: "Bank", at: "2026-10-31", statement: "2026-10", statementOf: "Bank" },
    });
    // The obligations' date is the tab's now.
    const filters = { ...NO_FILTERS, who: "NAT", at: "2026-10-31" };
    expect(
      opened({ tab: "obligations", obligations: { filters }, reconcile: { account: "Bank" } }),
    ).toMatchObject({
      tab: "reconcile",
      reconcile: {
        view: "obligations",
        account: "",
        at: "2026-10-31",
        obligations: { filters: { who: "NAT", at: "" } },
      },
    });
    const month = { tab: "obligations", obligations: { filters: { at: "2026-09" } } };
    expect(opened(month)).toMatchObject({ reconcile: { at: "2026-09-30" } });
  });

  it("falls back to the tab shown for a tab that is no longer there", () => {
    const page = new Page(hostOf());
    page.setState({ tab: "overview" });
    expect(page.getState()).toMatchObject({ tab: "calendar" });
  });
});

describe("problemText", () => {
  it("puts why there is no ledger into words", () => {
    expect(problemText({ kind: "loading" })).toBe("Loading…");
    expect(problemText({ kind: "failed", message: "boom" })).toBe("Loading failed: boom");
    expect(problemText({ kind: "none" })).toBe(problemText(undefined));
  });
});
