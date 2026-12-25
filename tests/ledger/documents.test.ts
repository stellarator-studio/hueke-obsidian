import { describe, expect, it } from "vitest";
import { documentPath, documentTarget, movedDocument } from "../../srcs/ledger/documents";

describe("documentTarget", () => {
  it.each([
    ["statements/card.pdf", { path: "books/statements/card.pdf" }],
    ["../scans/a b.png", { path: "scans/a b.png" }],
    ["/scans/a.png", { path: "scans/a.png" }],
    ["https://example.com/a.pdf", { url: "https://example.com/a.pdf" }],
    ["file:///etc/hosts", undefined],
    ["../../above.pdf", undefined],
    ["", undefined],
    ["a.pdf\nb.pdf", undefined],
  ])("reads %j from the file's folder", (value, target) => {
    expect(documentTarget("books/main.hueke", value)).toEqual(target);
  });
});

describe("documentPath", () => {
  it.each([
    ["main.hueke", "scans/a.png", "scans/a.png"],
    ["books/main.hueke", "books/scans/a.png", "scans/a.png"],
    ["books/main.hueke", "scans/a.png", "../scans/a.png"],
    ["books/2026/may.hueke", "books/a.png", "../a.png"],
    ["books/main.hueke", "books", "../books"],
    ["main.hueke", "https: a.png", "./https: a.png"],
  ])("from %s to %s is %s, and reads back", (source, path, written) => {
    expect(documentPath(source, path)).toBe(written);
    expect(documentTarget(source, written)).toEqual({ path });
  });
});

it("takes a web address only as Core writes one", () => {
  for (const value of ["HTTPS://a.example/x", "https://a.example/x y"])
    expect(documentTarget("main.hueke", value) ?? {}).not.toHaveProperty("url");
});

describe("movedDocument", () => {
  const moved = (value: string): string =>
    movedDocument("main.hueke", "years/2026.hueke", value, (path) => path === "scans/a.png");

  it("follows the file it names, and leaves anything else as written", () => {
    expect(moved("scans/a.png")).toBe("../scans/a.png");
    expect(moved("scans/gone.png")).toBe("scans/gone.png");
    expect(moved("https://example.com/a.png")).toBe("https://example.com/a.png");
  });
});
