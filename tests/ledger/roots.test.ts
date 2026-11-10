import { parse, type ModuleData } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { findRoots, inScope, scopeEntries } from "../../srcs/ledger/roots";

function modules(files: Readonly<Record<string, string>>): Map<string, ModuleData> {
  return new Map(Object.entries(files).map(([path, text]) => [path, parse(path, text)]));
}

const VAULT = modules({
  "home/main.hueke": "include 2026.hueke\n",
  "home/2026.hueke": "",
  "trip/japan.hueke": "include shared/rates.hueke\n",
  "trip/shared/rates.hueke": "",
  "drafts/scratch.hueke": "",
});

describe("scopeEntries", () => {
  it("takes one path per line, without surrounding slashes", () => {
    expect(scopeEntries(" /home/ \n\ntrip/japan.hueke\n")).toEqual(["home", "trip/japan.hueke"]);
  });
});

describe("inScope", () => {
  it("matches files and folders, not names that only start the same", () => {
    expect(inScope("home/main.hueke", ["home"])).toBe(true);
    expect(inScope("homework/a.hueke", ["home"])).toBe(false);
    expect(inScope("trip/japan.hueke", ["trip/japan.hueke"])).toBe(true);
    expect(inScope("anything.hueke", [])).toBe(true);
  });
});

describe("findRoots", () => {
  it("takes every module nobody includes when the scope is the whole vault", () => {
    expect(findRoots(VAULT, [])).toEqual([
      "drafts/scratch.hueke",
      "home/main.hueke",
      "trip/japan.hueke",
    ]);
  });

  it("looks only inside the folders of the scope", () => {
    expect(findRoots(VAULT, ["home", "trip"])).toEqual(["home/main.hueke", "trip/japan.hueke"]);
  });

  it("takes a file of the scope as a root even when it is included", () => {
    expect(findRoots(VAULT, ["home/2026.hueke"])).toEqual(["home/2026.hueke"]);
  });
});
