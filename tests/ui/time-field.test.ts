import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../srcs/i18n";
import { NO_TIME, type TimeParts } from "../../srcs/ledger/input";
import { addText, clockChip } from "../../srcs/ui/views/chips";
import { clockWheel } from "../../srcs/ui/views/pickers/clock";
import { timeChip, timeField } from "../../srcs/ui/views/forms/time-field";
import {
  chipsOf,
  DECLARATIONS,
  focused,
  ledger,
  left,
  surface,
  typed,
  type FakeElement,
} from "../helpers";

/** The hour and the minute a wheel is at: the number marked in each column. */
const at = (el: FakeElement): string =>
  columns(el)
    .map((column) => {
      const marked = column.all("is-now").map((cell) => cell.textContent);
      expect(marked).toHaveLength(1);
      expect(Number(marked[0])).toBe(Number(column.getAttribute("aria-valuenow")));
      return marked[0];
    })
    .join(":");

const columns = (el: FakeElement): FakeElement[] => el.all("hueke-wheel-column");

/** The hours or the minutes of a wheel. */
function column(el: FakeElement, which: "hour" | "minute"): FakeElement {
  const found = columns(el).find((x) => x.getAttribute("aria-label") === t(`clock.${which}`));
  if (!found) throw new Error(`no ${which}`);
  return found;
}

/** Presses a number of a column. */
const press = (el: FakeElement, n: number): void => {
  el.all("hueke-wheel-cell")[n]?.fire("click");
};

describe("clockWheel", () => {
  function wheel(clock: string) {
    const { el, html } = surface();
    const turned: string[] = [];
    const drawn = clockWheel(html, clock, (v) => turned.push(v));
    const set = (v: string): void => {
      drawn.set(v);
    };
    return { el, turned, set, hours: column(el, "hour"), minutes: column(el, "minute") };
  }

  it("has the 24 hours and the 60 minutes, at the time it is given", () => {
    const w = wheel("09:30");
    expect(columns(w.el).map((x) => x.all("hueke-wheel-cell").length)).toEqual([24, 60]);
    expect(columns(w.el).map((x) => x.getAttribute("role"))).toEqual(["spinbutton", "spinbutton"]);
    expect(at(w.el)).toBe("09:30");
    expect(w.turned).toEqual([]);
  });

  it("turns to a number pressed", () => {
    const w = wheel("09:30");
    press(w.hours, 18);
    press(w.minutes, 5);
    expect(at(w.el)).toBe("18:05");
    expect(w.turned).toEqual(["18:30", "18:05"]);
    // The one it is at changes nothing.
    press(w.minutes, 5);
    expect(w.turned).toHaveLength(2);
  });

  it("turns by one with an arrow key, and stops at its ends", () => {
    const w = wheel("22:01");
    for (let i = 0; i < 3; i++) w.hours.fire("keydown", { key: "ArrowDown" });
    for (let i = 0; i < 3; i++) w.minutes.fire("keydown", { key: "ArrowUp" });
    expect(w.turned).toEqual(["23:01", "23:00"]);
    expect(at(w.el)).toBe("23:00");
    w.hours.fire("keydown", { key: "5" });
    expect(w.turned).toHaveLength(2);
  });

  it("turns by one with each notch of a mouse wheel, however far it says", () => {
    const w = wheel("09:30");
    w.minutes.fire("wheel", { deltaY: 120, deltaMode: 0 });
    w.minutes.fire("wheel", { deltaY: 3, deltaMode: 1 });
    expect(at(w.el)).toBe("09:32");
    w.hours.fire("wheel", { deltaY: -53, deltaMode: 0 });
    expect(w.turned).toEqual(["09:31", "09:32", "08:32"]);
  });

  it("adds up the small steps of a trackpad", () => {
    const w = wheel("09:30");
    const scroll = (times: number): void => {
      for (let i = 0; i < times; i++) w.minutes.fire("wheel", { deltaY: 5, deltaMode: 0 });
    };
    scroll(2);
    expect(w.turned).toEqual([]);
    scroll(1);
    expect(w.turned).toEqual(["09:31"]);
    // What went past one step counts for the next.
    scroll(2);
    expect(w.turned).toEqual(["09:31", "09:32"]);
  });

  it("is at the number a swipe leaves in the middle", () => {
    const w = wheel("09:30");
    for (const x of [w.hours, w.minutes])
      for (const cell of x.all("hueke-wheel-cell")) cell.offsetHeight = 32;
    w.set("10:00");
    expect(w.hours.scrollTop).toBe(320);
    // The scroll that turning it makes is no swipe.
    w.hours.fire("scroll");
    expect(w.turned).toEqual([]);
    w.hours.scrollTop = 32 * 12 + 10;
    w.hours.fire("scroll");
    expect(w.turned).toEqual(["12:00"]);
    expect(at(w.el)).toBe("12:00");
  });

  it("follows a time typed beside it without telling, and stays at one that is none", () => {
    const w = wheel("09:30");
    w.set("18:45");
    expect(at(w.el)).toBe("18:45");
    for (const text of ["", "9", "24:00", "09:60", "noon"]) w.set(text);
    expect(at(w.el)).toBe("18:45");
    expect(w.turned).toEqual([]);
    press(w.hours, 7);
    expect(w.turned).toEqual(["07:45"]);
  });

  it("keeps the seconds written", () => {
    const w = wheel("09:30:15");
    press(w.minutes, 31);
    expect(w.turned).toEqual(["09:31:15"]);
    w.set("09:31");
    press(w.minutes, 32);
    expect(w.turned.at(-1)).toBe("09:32");
  });

  it("starts at midnight from a text that is no time", () => {
    const w = wheel("noon");
    expect(at(w.el)).toBe("00:00");
    expect(w.turned).toEqual([]);
  });
});

describe("clockChip", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  /** Stops the time of day, and nothing that waits. */
  const itIs = (hour: number, minute: number): void => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 20, hour, minute) });
  };

  const ZONES = ["Asia/Taipei", "Asia/Tokyo", "Europe/Paris"];
  const ADD = `${addText("Clock")}Taipei`;

  function clock(value = "", zone = "", touch = false, zoneNow = "") {
    const { el, html } = surface({ touch });
    const got: (readonly [string, string])[] = [];
    clockChip(html, {
      clock: value,
      zone,
      usual: "Asia/Taipei",
      field: "Clock",
      zoneNow: () => zoneNow,
      zones: () => ZONES.map((id) => ({ id, label: id })),
      readZone: (text) => ZONES.find((z) => z.endsWith(`/${text}`)) ?? text,
      onChange: (c, z) => got.push([c, z]),
    });
    const { body } = el.ownerDocument;
    const where = (): FakeElement => (touch ? body : el);
    return {
      el,
      got,
      body,
      /** Presses its chip; gives the text, in the field or in the sheet. */
      open(): FakeElement {
        el.one("hueke-chip-edit").fire("click");
        return where().one("hueke-form-clock-text");
      },
      zone: (): FakeElement => where().one("hueke-form-zone"),
    };
  }

  it("starts from now when asked for, in the ledger's zone, which is not written", () => {
    itIs(9, 5);
    const f = clock();
    expect(chipsOf(f.el)).toEqual([ADD]);
    expect(f.got).toEqual([]);
    const input = f.open();
    expect(input.value).toBe("09:05");
    expect(f.zone().value).toBe("Asia/Taipei");
    expect(focused(f.el)).toBe(input);
    expect(at(f.el)).toBe("09:05");
    expect(f.got).toEqual([["09:05", ""]]);
    input.fire("keydown", { key: "Enter" });
    expect(chipsOf(f.el)).toEqual(["09:05 Taipei×"]);
    // Fainter than one written.
    expect(f.el.one("hueke-form-zone-name").classList.contains("is-usual")).toBe(true);
  });

  it("starts from now in the device's zone where that is another", () => {
    itIs(9, 5);
    const f = clock("", "", false, "Asia/Tokyo");
    const input = f.open();
    expect(f.zone().value).toBe("Asia/Tokyo");
    expect(f.got).toEqual([["09:05", "Asia/Tokyo"]]);
    input.fire("keydown", { key: "Enter" });
    expect(chipsOf(f.el)).toEqual(["09:05 Tokyo×"]);
  });

  it("starts from the time it has, and is taken away with its ×, the zone too", () => {
    const f = clock("18:30", "Asia/Tokyo");
    expect(chipsOf(f.el)).toEqual(["18:30 Tokyo×"]);
    const name = f.el.one("hueke-form-zone-name");
    expect(name.getAttribute("title")).toBe("Asia/Tokyo");
    expect(name.classList.contains("is-usual")).toBe(false);
    const input = f.open();
    expect(input.value).toBe("18:30");
    expect(at(f.el)).toBe("18:30");
    expect(f.got).toEqual([]);
    input.fire("keydown", { key: "Escape" });
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.got).toEqual([["", ""]]);
    expect(chipsOf(f.el)).toEqual([ADD]);
  });

  it("has its text follow the wheel at once, and the form once it stands", async () => {
    const f = clock("18:30");
    const input = f.open();
    for (const n of [43, 44, 45]) press(column(f.el, "minute"), n);
    expect(input.value).toBe("18:45");
    expect(f.got).toEqual([]);
    await typed();
    expect(f.got).toEqual([["18:45", ""]]);
  });

  it("has the wheel follow what is typed", async () => {
    const f = clock("18:30");
    const input = f.open();
    input.type("930");
    // Left as typed meanwhile.
    expect(input.value).toBe("930");
    expect(f.got).toEqual([["09:30", ""]]);
    await typed();
    expect(at(f.el)).toBe("09:30");
    expect(f.got).toHaveLength(1);
  });

  it("shows the wheel while the time has the focus, and the zones while the zone has it", async () => {
    const f = clock("18:30");
    const input = f.open();
    const wheel = f.el.one("hueke-clock-drop");
    const zones = (): FakeElement | undefined => f.zone().parent?.one("hueke-picker-drop");
    expect([wheel.hidden, zones()?.hidden]).toEqual([false, true]);
    f.zone().focus();
    await left();
    // From one to the other is not leaving the field.
    expect(f.el.one("hueke-form-clock-text")).toBe(input);
    expect([wheel.hidden, zones()?.hidden]).toEqual([true, false]);
    input.focus();
    expect([wheel.hidden, zones()?.hidden]).toEqual([false, true]);
  });

  it("takes a zone by its city, by Enter on the first one found, or from the list", () => {
    const typedIn = clock("18:30");
    typedIn.open();
    typedIn.zone().type("Tokyo");
    expect(typedIn.got).toEqual([["18:30", "Asia/Tokyo"]]);
    const entered = clock("18:30");
    entered.open();
    entered.zone().focus();
    entered.zone().type("par");
    entered.zone().fire("keydown", { key: "Enter" });
    expect(entered.got.at(-1)).toEqual(["18:30", "Europe/Paris"]);
    expect(chipsOf(entered.el)).toEqual(["18:30 Paris×"]);
    const pressed = clock("18:30", "Asia/Tokyo");
    pressed.open();
    pressed.zone().focus();
    const rows = pressed.zone().parent?.all("hueke-picker-row") ?? [];
    expect(rows.map((x) => x.textContent)).toEqual(ZONES);
    rows[0]?.fire("click");
    // The ledger's own is not written.
    expect(pressed.got).toEqual([["18:30", ""]]);
    expect(chipsOf(pressed.el)).toEqual(["18:30 Taipei×"]);
  });

  it("is a dashed chip again once emptied and left", async () => {
    const f = clock("18:30");
    const input = f.open();
    input.type("");
    input.blur();
    await left();
    expect(f.got).toEqual([["", ""]]);
    expect(chipsOf(f.el)).toEqual([ADD]);
  });

  it("opens in a sheet on a touch screen, without the keyboard", async () => {
    itIs(9, 5);
    const f = clock("", "", true);
    const input = f.open();
    expect(f.body.one("hueke-sheet-title").textContent).toBe("Clock");
    expect(f.el.tags("input")).toEqual([]);
    expect(f.got).toEqual([["09:05", ""]]);
    // The keyboard comes with the focus in the text.
    expect(focused(f.el)).toBe(f.body.one("hueke-sheet"));
    // The wheel gives way only to the list of zones.
    const wheel = f.body.one("hueke-clock-drop");
    expect(wheel.hidden).toBe(false);
    f.zone().focus();
    expect(wheel.hidden).toBe(true);
    input.focus();
    expect(wheel.hidden).toBe(false);
    press(column(f.body, "hour"), 21);
    expect(input.value).toBe("21:05");
    await typed();
    expect(f.body.tags("button").at(-1)?.textContent).toBe(t("form.done"));
    f.body.tags("button").at(-1)?.fire("click");
    expect(f.body.all("hueke-sheet")).toEqual([]);
    expect(f.body.all("hueke-sheet-cover")).toEqual([]);
    expect(chipsOf(f.el)).toEqual(["21:05 Taipei×"]);
  });
});

const LEDGER = ledger(DECLARATIONS);

describe("timeField", () => {
  function time(value: TimeParts, open?: boolean) {
    const { el, html } = surface();
    const got: TimeParts[] = [];
    timeField(html, {
      value,
      label: "Accounting",
      placeholder: "2026-11",
      ledger: LEDGER,
      ...(open !== undefined && { open }),
      onChange: (v) => got.push(v),
    });
    const [date] = el.one("hueke-date").tags("input");
    if (!date) throw new Error("no date");
    return { el, got, date };
  }

  it("has the date in a field, and the time of day with its zone as one chip", () => {
    const f = time({ date: "2026-11-02", clock: "09:30", zone: "Asia/Tokyo" });
    expect(f.date.value).toBe("2026-11-02");
    expect(f.date.getAttribute("aria-label")).toBe("Accounting");
    expect(f.date.getAttribute("aria-expanded")).toBe("false");
    expect(focused(f.el)).toBeNull();
    expect(chipsOf(f.el)).toEqual(["09:30 Tokyo×"]);
    expect(chipsOf(time(NO_TIME).el)).toEqual([`${addText(t("form.clock"))}Taipei`]);
  });

  it("tells of the whole time as one part changes", () => {
    const f = time({ date: "2026-11-02", clock: "09:30", zone: "Asia/Tokyo" });
    f.date.type("２０２６-11");
    f.el.one("hueke-chip-edit").fire("click");
    f.el.one("hueke-form-clock-text").type("10");
    f.el.one("hueke-form-clock-text").fire("keydown", { key: "Enter" });
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.got).toEqual([
      { date: "2026-11", clock: "09:30", zone: "Asia/Tokyo" },
      { date: "2026-11", clock: "10:00", zone: "Asia/Tokyo" },
      { date: "2026-11", clock: "", zone: "" },
    ]);
  });

  it("opens its date picker at once when asked to", () => {
    const f = time(NO_TIME, true);
    expect(focused(f.el)).toBe(f.date);
    expect(f.date.getAttribute("aria-expanded")).toBe("true");
    expect(f.got).toEqual([]);
  });
});

describe("timeChip", () => {
  function time(value: TimeParts, touch = false) {
    const { el, html } = surface({ touch });
    const got: TimeParts[] = [];
    timeChip(html, {
      value,
      label: "Effective",
      placeholder: "2026-10-12",
      ledger: LEDGER,
      near: () => "2025-03-30",
      onChange: (v) => got.push(v),
    });
    const { body } = el.ownerDocument;
    const where = touch ? body : el;
    return {
      el,
      got,
      body,
      /** Presses its chip; gives the date, the time of day and the zone. */
      open(): readonly [date: FakeElement, clock: FakeElement, zone: FakeElement] {
        el.one("hueke-chip-edit").fire("click");
        const [date] = where.one("hueke-date").tags("input");
        if (!date) throw new Error("no date");
        return [date, where.one("hueke-form-clock-text"), where.one("hueke-form-zone")];
      },
    };
  }

  it.each<readonly [string, TimeParts]>([
    ["2026-10-12 09:30 Tokyo×", { date: "2026-10-12", clock: "09:30", zone: "Asia/Tokyo" }],
    ["2026-10-12 09:30 Taipei×", { date: "2026-10-12", clock: "09:30", zone: "" }],
    ["2026-10-12 Tokyo×", { date: "2026-10-12", clock: "", zone: "Asia/Tokyo" }],
    // A date alone is in no zone to speak of.
    ["2026-10-12×", { date: "2026-10-12", clock: "", zone: "" }],
  ])("shows a time as one chip, %s", (chip, value) => {
    expect(chipsOf(time(value).el)).toEqual([chip]);
  });

  it("is typed in its parts side by side, and may have no time of day", async () => {
    const f = time(NO_TIME);
    expect(chipsOf(f.el)).toEqual([addText("Effective")]);
    const [date, clock] = f.open();
    // The calendar is open at once, where the transaction is, and no time of day is put in.
    expect(focused(f.el)).toBe(date);
    expect(date.getAttribute("aria-expanded")).toBe("true");
    expect(f.el.one("hueke-date").textContent).toContain("2025");
    expect(clock.value).toBe("");
    date.type("2026-10-13");
    clock.focus();
    await left();
    expect(f.el.one("hueke-form-clock-text")).toBe(clock);
    clock.type("930");
    clock.fire("keydown", { key: "Enter" });
    expect(f.got).toEqual([
      { date: "2026-10-13", clock: "", zone: "" },
      { date: "2026-10-13", clock: "09:30", zone: "" },
    ]);
    expect(chipsOf(f.el)).toEqual(["2026-10-13 09:30 Taipei×"]);
    f.el.one("hueke-chip-remove").fire("click");
    expect(f.got.at(-1)).toEqual(NO_TIME);
    expect(chipsOf(f.el)).toEqual([addText("Effective")]);
  });

  it("is all in one sheet on a touch screen, the calendar first while there is no date", () => {
    const f = time({ date: "2026-10-12", clock: "09:30", zone: "" }, true);
    const [, clock] = f.open();
    expect(f.body.all("hueke-sheet")).toHaveLength(1);
    expect(f.body.one("hueke-sheet-title").textContent).toBe("Effective");
    clock.type("10");
    f.body.one("hueke-sheet").tags("button").at(-1)?.fire("click");
    expect(f.body.all("hueke-sheet")).toEqual([]);
    expect(chipsOf(f.el)).toEqual(["2026-10-12 10:00 Taipei×"]);

    // The calendar closed without a date: the time was not wanted.
    const none = time(NO_TIME, true);
    none.open();
    expect(none.body.all("hueke-sheet")).toHaveLength(2);
    none.body.all("hueke-sheet-cover").at(-1)?.fire("click");
    expect(none.body.all("hueke-sheet")).toEqual([]);
    expect(chipsOf(none.el)).toEqual([addText("Effective")]);
    expect(none.got).toEqual([]);
  });
});
