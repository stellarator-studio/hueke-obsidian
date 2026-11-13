import { describe, expect, it } from "vitest";
import { setOption, type TextPatch } from "@hueke/hueke";
import { applyPatches } from "../../srcs/ledger/patch";
import { ledger } from "../helpers";

/** The patches `setOption` gives for a root module with this text. */
function patchesOf(text: string, name: string, value?: string): TextPatch[] {
  return setOption(ledger(text), name, value);
}

/** The root module's text after the patches `setOption` gives for it. */
function changed(text: string, name: string, value?: string): string | undefined {
  return applyPatches(text, text, patchesOf(text, name, value));
}

describe("applyPatches", () => {
  it("changes a setting written once", () => {
    expect(changed("option week-start monday\n", "week-start", "sunday")).toBe(
      "option week-start sunday\n",
    );
  });

  it("inserts a setting not written after the last option", () => {
    const text = "option timezone Asia/Taipei\n\ncommodity NTD\n";
    expect(changed(text, "week-start", "sunday")).toBe(
      "option timezone Asia/Taipei\noption week-start sunday\n\ncommodity NTD\n",
    );
  });

  it("gives the first writing the new value and removes the others", () => {
    const text = "option timezone UTC\noption timezone Asia/Tokyo\n\ncommodity NTD\n";
    expect(changed(text, "timezone", "Asia/Taipei")).toBe(
      "option timezone Asia/Taipei\n\ncommodity NTD\n",
    );
  });

  it("removes every writing of a setting", () => {
    const text = "option week-start sunday\noption timezone UTC\noption week-start friday\n";
    expect(changed(text, "week-start")).toBe("option timezone UTC\n");
  });

  it("applies the patches whatever order they are given in", () => {
    const text = "option timezone UTC\noption timezone Asia/Tokyo\n\ncommodity NTD\n";
    const patches = patchesOf(text, "timezone", "Asia/Taipei");
    expect(patches.length).toBeGreaterThan(1);
    expect(applyPatches(text, text, [...patches].reverse())).toBe(
      applyPatches(text, text, patches),
    );
  });

  it("applies the patches to the text the ledger's root module was parsed from", () => {
    const text = "option week-start monday\n";
    const hueke = ledger(text);
    const base = hueke.data.get(hueke.root)?.text ?? "";
    expect(applyPatches(text, base, setOption(hueke, "week-start", "sunday"))).toBe(
      "option week-start sunday\n",
    );
  });

  it("applies nothing when a line was added elsewhere after parsing, though an insertion expects nothing", () => {
    const text = "option timezone Asia/Taipei\n\ncommodity NTD\n";
    const patches = patchesOf(text, "week-start", "sunday");
    expect(patches).toMatchObject([{ expect: "" }]);
    expect(applyPatches(`; my ledger\n${text}`, text, patches)).toBe(undefined);
  });

  it("applies nothing when a patch's expected text was edited after parsing", () => {
    const text = "option timezone UTC\noption timezone Asia/Tokyo\n";
    const patches = patchesOf(text, "timezone", "Asia/Taipei");
    // The second line changed: the first patch still matches, the second does not.
    const edited = "option timezone UTC\noption timezone Europe/Paris\n";
    expect(applyPatches(edited, text, patches)).toBe(undefined);
    expect(applyPatches(edited, edited, patches)).toBe(undefined);
  });

  it("applies nothing when the file got shorter than a patch's end", () => {
    const text = "option timezone UTC\noption timezone Asia/Tokyo\n";
    const patches = patchesOf(text, "timezone", "Asia/Taipei");
    const shorter = "option timezone UTC\n";
    expect(applyPatches(shorter, text, patches)).toBe(undefined);
    expect(applyPatches(shorter, shorter, patches)).toBe(undefined);
  });

  it("returns the text as it is for no patches", () => {
    const text = "option week-start sunday\n";
    expect(patchesOf(text, "week-start", "sunday")).toEqual([]);
    expect(applyPatches(text, text, [])).toBe(text);
  });
});
