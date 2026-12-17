import { balance, check } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import { collect, initLedger, type Read } from "../../srcs/ledger/load";

const FILES: Readonly<Record<string, string>> = {
  "ledger/main.hueke": `option timezone Asia/Taipei
commodity NTD
    precision 0
include 2026/10.hueke
`,
  "ledger/2026/10.hueke": `include 11.hueke

2026-10-12 * "Lunch"
    Expenses:Food     180 NTD
    Assets:Cash      -180 NTD
`,
  "ledger/2026/11.hueke": `2026-11-02 * "Dinner"
    Expenses:Food     220 NTD
    Assets:Cash      -220 NTD
`,
};

/** Reads from FILES and records each path read. */
function reader(files: Readonly<Record<string, string>>): { read: Read; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    read: (path) => {
      reads.push(path);
      return Promise.resolve(files[path]);
    },
  };
}

/** Collects `root` and initializes a ledger from it, as the store does. */
async function load(
  root: string,
  read: Read,
  options: { readonly strict?: boolean } = {},
  previous?: Awaited<ReturnType<typeof collect>>,
) {
  const parsed = await collect(root, read, previous);
  return { ledger: initLedger(root, parsed, options), parsed };
}

describe("collect and initLedger", () => {
  it("reads the root and every module it includes, as include paths resolve", async () => {
    const { read, reads } = reader(FILES);
    const { ledger, parsed } = await load("ledger/main.hueke", read);
    expect(reads).toEqual(["ledger/main.hueke", "ledger/2026/10.hueke", "ledger/2026/11.hueke"]);
    expect([...parsed.keys()]).toEqual(reads);
    expect(check(ledger)).toEqual([]);
    expect(balance(ledger).find((r) => r.account === "Expenses:Food")?.amounts).toEqual([
      { value: "400", commodity: "NTD" },
    ]);
  });

  it("leaves out a module that cannot be read, and Core reports it", async () => {
    const files = { ...FILES };
    delete files["ledger/2026/11.hueke"];
    const { ledger, parsed } = await load("ledger/main.hueke", reader(files).read);
    expect([...parsed.keys()]).toEqual(["ledger/main.hueke", "ledger/2026/10.hueke"]);
    expect(check(ledger).map((d) => [d.code, d.source])).toEqual([
      ["module.missing", "ledger/2026/10.hueke"],
    ]);
  });

  it("reports a missing root as module.missing", async () => {
    const { ledger } = await load("ledger/none.hueke", reader(FILES).read);
    expect(check(ledger).map((d) => d.code)).toEqual(["module.missing"]);
  });

  it("reuses the parse of a module whose text is unchanged", async () => {
    const first = await load("ledger/main.hueke", reader(FILES).read);
    const changed = { ...FILES, "ledger/main.hueke": `${FILES["ledger/main.hueke"] ?? ""}\n` };
    const second = await load("ledger/main.hueke", reader(changed).read, {}, first.parsed);
    expect(second.parsed.get("ledger/2026/10.hueke")).toBe(
      first.parsed.get("ledger/2026/10.hueke"),
    );
    expect(second.parsed.get("ledger/main.hueke")).not.toBe(first.parsed.get("ledger/main.hueke"));
  });

  it("loads in strict mode when asked", async () => {
    const { ledger } = await load("ledger/main.hueke", reader(FILES).read, { strict: true });
    expect(check(ledger).map((d) => d.code)).toContain("strict.undeclared");
  });
});
