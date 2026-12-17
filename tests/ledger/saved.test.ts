import { describe, expect, it } from "vitest";
import { savedCount, savedObject, savedText } from "../../srcs/ledger/saved";

describe("savedObject", () => {
  it("keeps an object and gives no fields for anything else", () => {
    expect(savedObject({ a: 1 })).toEqual({ a: 1 });
    for (const data of [undefined, null, "text", 3, [1, 2]]) expect(savedObject(data)).toEqual({});
  });
});

describe("savedText", () => {
  it("takes text that matches the pattern, else the fallback", () => {
    const data = { tab: "calendar", date: "2026-11", count: 3 };
    expect(savedText(data, "tab", "flow")).toBe("calendar");
    expect(savedText(data, "count", "flow")).toBe("flow");
    expect(savedText(data, "missing", "flow")).toBe("flow");
    expect(savedText(data, "date", "", /^\d{4}-\d{2}-\d{2}$/)).toBe("");
    expect(savedText(data, "date", "", /^\d{4}-\d{2}$/)).toBe("2026-11");
  });
});

describe("savedCount", () => {
  it("takes a whole number of at least 0, else 0", () => {
    const data = { a: 5, b: -1, c: 2.5, d: "5" };
    expect(savedCount(data, "a")).toBe(5);
    expect(savedCount(data, "b")).toBe(0);
    expect(savedCount(data, "c")).toBe(0);
    expect(savedCount(data, "d")).toBe(0);
    expect(savedCount(data, "e")).toBe(0);
  });
});
