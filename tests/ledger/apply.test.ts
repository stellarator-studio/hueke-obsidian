import type { TextPatch } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { applyEdits, restore, type TextFiles } from "../../srcs/ledger/apply";
import type { FileEdit } from "../../srcs/ledger/write";

/** An edit that adds a line at the end of a file's text. */
const adding = (path: string, base: string, line: string): FileEdit => {
  const patch: TextPatch = {
    source: path,
    start: base.length,
    end: base.length,
    expect: "",
    text: line,
  };
  return { path, base, patches: [patch] };
};

/**
 * Files in memory, by path, with what goes wrong when one is written: `before` runs first, as
 * another program would write then, and `fails` says how writing it ends.
 */
function filesOf(texts: Record<string, string>) {
  const trouble = {
    before: (_path: string): void => undefined,
    fails: (_path: string): "no" | "unwritten" | "written" => "no",
  };
  const files: TextFiles<string> = {
    find: (path) => (path in texts ? path : undefined),
    read: (path) => {
      const text = texts[path];
      return text === undefined ? Promise.reject(new Error("no file")) : Promise.resolve(text);
    },
    process: (path, change) => {
      trouble.before(path);
      const how = trouble.fails(path);
      if (how !== "unwritten") texts[path] = change(texts[path] ?? "");
      return how === "no" ? Promise.resolve() : Promise.reject(new Error("cannot write"));
    },
  };
  return { files, texts, trouble };
}

const EDITS = [adding("a.hueke", "a\n", "one\n"), adding("b.hueke", "b\n", "two\n")];

describe("applyEdits", () => {
  it("writes every file, and says what each was before", async () => {
    const { files, texts } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    expect(await applyEdits(files, EDITS)).toEqual([
      { file: "a.hueke", before: "a\n", after: "a\none\n" },
      { file: "b.hueke", before: "b\n", after: "b\ntwo\n" },
    ]);
    expect(texts).toEqual({ "a.hueke": "a\none\n", "b.hueke": "b\ntwo\n" });
  });

  it("writes none when one has another text, or is not there", async () => {
    const changed = filesOf({ "a.hueke": "a\n", "b.hueke": "b, changed\n" });
    expect(await applyEdits(changed.files, EDITS)).toBeUndefined();
    expect(changed.texts["a.hueke"]).toBe("a\n");
    const missing = filesOf({ "a.hueke": "a\n" });
    expect(await applyEdits(missing.files, EDITS)).toBeUndefined();
    expect(missing.texts).toEqual({ "a.hueke": "a\n" });
  });

  it("puts back what it wrote when a file changes between the check and its write", async () => {
    const { files, texts, trouble } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    trouble.before = (path) => {
      if (path === "b.hueke") texts[path] = "b, changed\n";
    };
    expect(await applyEdits(files, EDITS)).toBeUndefined();
    expect(texts).toEqual({ "a.hueke": "a\n", "b.hueke": "b, changed\n" });
  });

  it("puts back what it wrote when a file cannot be written", async () => {
    const { files, texts, trouble } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    trouble.fails = (path) => (path === "b.hueke" ? "unwritten" : "no");
    expect(await applyEdits(files, EDITS)).toBeUndefined();
    expect(texts).toEqual({ "a.hueke": "a\n", "b.hueke": "b\n" });
  });

  it("takes a file as written when its text got there though writing it failed", async () => {
    const { files, texts, trouble } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    trouble.fails = (path) => (path === "b.hueke" ? "written" : "no");
    expect(await applyEdits(files, EDITS)).toHaveLength(2);
    expect(texts["b.hueke"]).toBe("b\ntwo\n");
  });
});

describe("restore", () => {
  it("puts every file back as it was", async () => {
    const { files, texts } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    const written = (await applyEdits(files, EDITS)) ?? [];
    expect(await restore(files, written)).toBe(true);
    expect(texts).toEqual({ "a.hueke": "a\n", "b.hueke": "b\n" });
  });

  it("puts none back once one was changed or deleted since", async () => {
    const { files, texts } = filesOf({ "a.hueke": "a\n", "b.hueke": "b\n" });
    const written = (await applyEdits(files, EDITS)) ?? [];
    texts["b.hueke"] = "b\ntwo\nmore\n";
    expect(await restore(files, written)).toBe(false);
    expect(texts).toEqual({ "a.hueke": "a\none\n", "b.hueke": "b\ntwo\nmore\n" });
    delete texts["b.hueke"];
    expect(await restore(files, written)).toBe(false);
    expect(texts).toEqual({ "a.hueke": "a\none\n" });
  });
});
