import { serialize } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  editedNames,
  isPlainTag,
  noWords,
  referenceOf,
  wordsIn,
  wordsOf,
  wordsRecord,
  type Words,
} from "../../srcs/ledger/record-words";
import { DECLARATIONS, ledger, record } from "../helpers";

const LOST = "nothing to read";
const HUEKE = ledger(DECLARATIONS);

/** A header with another of its words, as it is then written. */
function changed(header: string, words: Partial<Words>): string {
  const written = record(`${header}\n`);
  const { effective } = written;
  const names = editedNames({ ...wordsOf(written), ...words }, written, LOST);
  return serialize(HUEKE, {
    kind: "transaction",
    effective,
    ...names,
    lines: [],
    postings: [],
  }).trimEnd();
}

const FULL = "2026-10-11 %t_taxi @NAT @payer:acme ^trip #food #refund:t_old #shared:osaka:t1";

describe("wordsOf", () => {
  it("gives each kind as words without their signs, scopes and roles kept", () => {
    expect(wordsOf(record(`${FULL}\n`))).toEqual({
      anchor: "t_taxi",
      entities: "NAT payer:acme",
      primary: "trip",
      tags: "food refund:t_old shared:osaka:t1",
    });
  });

  it("keeps the period of an ID and of a tag", () => {
    expect(wordsOf(record("2026-10-11 %card/2026-10 #statement:card/2026-09\n"))).toEqual({
      ...noWords(),
      anchor: "card/2026-10",
      tags: "statement:card/2026-09",
    });
  });

  it("is empty for a record with none", () => {
    expect(wordsOf(record("2026-10-11\n"))).toEqual(noWords());
  });
});

describe("isPlainTag", () => {
  it.each([
    ["#food", true],
    ["#refund:t_old", false],
    ["#shared:osaka:t1", false],
    ["#statement:card/2026-09", false],
  ])("tells whether %s names no record", (tag, plain) => {
    expect(record(`2026-10-11 ${tag}\n`).tags.map(isPlainTag)).toEqual([plain]);
  });
});

describe("editedNames", () => {
  it("leaves words not changed exactly as written", () => {
    const written = record(`${FULL}\n`);
    const names = editedNames(wordsOf(written), written, LOST);
    expect(names.anchor).toBe(written.anchor);
    expect(names.primaryTag).toBe(written.primaryTag);
    expect(names.refs).toBe(written.refs);
    expect(names.tags).toBe(written.tags);
    // The names alone, not the rest of the record.
    expect(Object.keys(names).sort()).toEqual(["anchor", "primaryTag", "refs", "tags"]);
  });

  it.each<readonly [string, Partial<Words>, string, string]>([
    ["the ID", { anchor: "t_cab" }, "%t_taxi", "%t_cab"],
    ["the entities", { entities: "AMY" }, "@NAT @payer:acme", "@AMY"],
    ["the primary tag", { primary: "work" }, "^trip", "^work"],
    [
      "the tags",
      { tags: "food refund:t_new" },
      "#food #refund:t_old #shared:osaka:t1",
      "#food #refund:t_new",
    ],
  ])("changes %s alone, the others as they were", (_what, words, from, to) => {
    expect(changed(FULL, words)).toBe(FULL.replace(from, to));
    const written = record(`${FULL}\n`);
    const names = editedNames({ ...wordsOf(written), ...words }, written, LOST);
    if (words.tags === undefined) expect(names.tags).toBe(written.tags);
    if (words.entities === undefined) expect(names.refs).toBe(written.refs);
  });

  it("takes away a kind emptied", () => {
    expect(changed(FULL, noWords())).toBe("2026-10-11");
    expect(changed(FULL, { primary: "" })).toBe(FULL.replace(" ^trip", ""));
  });

  it("reads the words of a new record", () => {
    const words = { anchor: "t1", entities: "NAT", primary: "trip", tags: "food  home" };
    const names = editedNames(words, undefined, LOST);
    expect(wordsOf(names)).toEqual({ ...words, tags: "food home" });
    expect(editedNames(noWords(), undefined, LOST)).toEqual({ refs: [], tags: [] });
  });

  it.each<readonly [string, Partial<Words>]>([
    ["an ID with a comment in it", { anchor: "foo;bar", tags: "food new" }],
    ["an ID with a comment alone in it", { anchor: "foo;bar" }],
    ["a tag with a comment in it", { tags: "food ;new" }],
    ["a tag with a description in it", { tags: 'food"new"' }],
    ["a tag with an entity in it", { tags: "food @AMY" }],
    ["two IDs", { anchor: "t1 t2" }],
  ])("throws for %s, and drops none of the others", (_what, words) => {
    expect(() => changed(FULL, words)).toThrow(/\S/);
  });

  it("throws what Core says of a word it cannot read", () => {
    expect(() => changed(FULL, { tags: "tr!p" })).toThrow("tr!p");
    expect(() => changed(FULL, { primary: "one two" })).toThrow(/\S/);
  });
});

describe("wordsRecord", () => {
  it("is a header of one kind of words, and none without any", () => {
    expect(wordsRecord("#", "food  home")).toBe("2000-01-01 #food #home");
    expect(wordsRecord("%", "t1")).toBe("2000-01-01 %t1");
    expect(wordsRecord("@", " ")).toBeUndefined();
  });
});

describe("wordsIn and referenceOf", () => {
  it("split words at their spaces, and a role from its entity", () => {
    expect(wordsIn("  NAT payer:acme ")).toEqual(["NAT", "payer:acme"]);
    expect(wordsIn("")).toEqual([]);
    expect(referenceOf("NAT")).toEqual({ role: "person", entity: "NAT" });
    expect(referenceOf("payer:acme")).toEqual({ role: "payer", entity: "acme" });
  });
});
