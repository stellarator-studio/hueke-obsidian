import { Hueke, parse } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { fileTree, type FileNode } from "../../srcs/ledger/files";

/** A ledger from several modules; `main.hueke` is the root. */
function ledgerOf(files: Readonly<Record<string, string>>): Hueke {
  const hueke = new Hueke();
  for (const [path, text] of Object.entries(files)) hueke.load(path, parse(path, text));
  hueke.init("main.hueke");
  return hueke;
}

/** Each file with its depth, in tree order. */
function outline(nodes: readonly FileNode[], depth = 0): string[] {
  return nodes.flatMap((n) =>
    n.missing
      ? [
          `${"  ".repeat(depth)}${n.path} missing at ${n.place.source}:${String(n.place.line)}${n.group ? " group" : ""}`,
        ]
      : [
          `${"  ".repeat(depth)}${n.path} (${String(n.transactions)})${n.group ? " group" : ""}`,
          ...outline(n.children, depth + 1),
        ],
  );
}

const LUNCH = `2026-10-12 * "Lunch"
    Expenses:Food     180 NTD
    Assets:Cash      -180 NTD
`;

describe("fileTree", () => {
  it("nests the modules by include, in written order, with the transactions each writes", () => {
    const hueke = ledgerOf({
      "main.hueke": `option timezone Asia/Taipei
include accounts.hueke
include 2026/10.hueke

${LUNCH}`,
      "accounts.hueke": "commodity NTD\n    precision 0\n",
      "2026/10.hueke": `include 10-trip.hueke

${LUNCH}
${LUNCH}`,
      "2026/10-trip.hueke": LUNCH,
      "other.hueke": LUNCH,
    });
    expect(outline(fileTree(hueke))).toEqual([
      "main.hueke (1)",
      "  accounts.hueke (0)",
      "  2026/10.hueke (2)",
      "    2026/10-trip.hueke (1)",
    ]);
  });

  it("lists the modules of the ledger, in module order", () => {
    const hueke = ledgerOf({
      "main.hueke": "include b.hueke\ninclude a.hueke\n",
      "a.hueke": "include c.hueke\n",
      "b.hueke": "include c.hueke\ninclude d.hueke\n",
      "c.hueke": LUNCH,
      "d.hueke": LUNCH,
    });
    const paths = (nodes: readonly FileNode[]): string[] =>
      nodes.flatMap((n) => (n.missing ? [] : [n.path, ...paths(n.children)]));
    expect(paths(fileTree(hueke))).toEqual(hueke.modules);
  });

  it("lists a module once, under the include that first reaches it", () => {
    const hueke = ledgerOf({
      "main.hueke": "include a.hueke\ninclude b.hueke\ninclude a.hueke\n",
      "a.hueke": "include main.hueke\n",
      "b.hueke": "include a.hueke\n",
    });
    expect(outline(fileTree(hueke))).toEqual(["main.hueke (0)", "  a.hueke (0)", "  b.hueke (0)"]);
  });

  it("lists an include of a module that was not loaded at its line, and skips a faulty path", () => {
    const hueke = ledgerOf({
      "main.hueke": "include a.hueke\ninclude ../outside.hueke\ninclude 2026/\n",
      "a.hueke": "; months\ninclude 2026/11.hueke\n",
    });
    expect(outline(fileTree(hueke))).toEqual([
      "main.hueke (0)",
      "  a.hueke (0)",
      "    2026/11.hueke missing at a.hueke:2",
    ]);
  });

  it("lists each include of a module that was not loaded", () => {
    const hueke = ledgerOf({ "main.hueke": "include gone.hueke\ninclude gone.hueke\n" });
    expect(outline(fileTree(hueke))).toEqual([
      "main.hueke (0)",
      "  gone.hueke missing at main.hueke:1",
      "  gone.hueke missing at main.hueke:2",
    ]);
  });

  it("has nothing when the root was not loaded", () => {
    expect(fileTree(ledgerOf({ "a.hueke": LUNCH }))).toEqual([]);
  });

  it("lists the group ledgers the root's shared accounts refer to, at their accounts", () => {
    const shared = (name: string) =>
      `account Shared:${name}\n    source trips/${name}.hueke as ${name}\n    self @ME\n`;
    const hueke = ledgerOf({
      "main.hueke": `account-root Shared shared\n${shared("tokyo")}include a.hueke\n${shared("osaka")}`,
      "a.hueke": LUNCH,
      "trips/tokyo.hueke": `module shared\n    share @ME 1\n\n${LUNCH}`,
    });
    expect(outline(fileTree(hueke))).toEqual([
      "main.hueke (0)",
      "  trips/tokyo.hueke (1) group",
      "  a.hueke (1)",
      "  trips/osaka.hueke missing at main.hueke:6 group",
    ]);
  });

  it("marks a root that is a group ledger on its own", () => {
    const hueke = ledgerOf({
      "main.hueke": `module shared\n    share @ME 1\ninclude a.hueke\ninclude gone.hueke\n\n${LUNCH}`,
      "a.hueke": LUNCH,
    });
    // Core rejects a group ledger's include lines, so none is listed, found or not.
    expect(outline(fileTree(hueke))).toEqual(["main.hueke (1) group"]);
  });

  describe("leaves out what Core does not read", () => {
    const GROUP = `module shared\n    share @ME 1\n\n${LUNCH}`;
    const SHARED = (name: string, path = "trip.hueke") =>
      `account Shared:${name}\n    source ${path} as ${name}\n    self @ME\n`;
    it("an included group ledger", () => {
      const hueke = ledgerOf({ "main.hueke": "include trip.hueke\n", "trip.hueke": GROUP });
      expect(outline(fileTree(hueke))).toEqual(["main.hueke (0)"]);
    });
    it.each([
      ["included first", `include trip.hueke\naccount-root Shared shared\n${SHARED("a")}`],
      ["referred to first", `account-root Shared shared\n${SHARED("a")}include trip.hueke\n`],
      ["referred to twice", `account-root Shared shared\n${SHARED("a")}${SHARED("b")}`],
    ])("a module %s and then again", (_, main) => {
      const hueke = ledgerOf({ "main.hueke": main, "trip.hueke": GROUP });
      expect(outline(fileTree(hueke))).toEqual(["main.hueke (0)"]);
    });
    it("a referred module without its module declaration", () => {
      const hueke = ledgerOf({
        "main.hueke": `account-root Shared shared\n${SHARED("a")}`,
        "trip.hueke": LUNCH,
      });
      expect(outline(fileTree(hueke))).toEqual(["main.hueke (0)"]);
    });
  });
});
