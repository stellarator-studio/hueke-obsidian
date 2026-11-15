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
      ? [`${"  ".repeat(depth)}${n.path} missing at ${n.place.source}:${String(n.place.line)}`]
      : [
          `${"  ".repeat(depth)}${n.path} (${String(n.transactions)})`,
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
});
