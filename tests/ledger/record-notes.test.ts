import { serialize, type PostingData } from "@hueke/hueke";
import { describe, expect, it } from "vitest";
import {
  commentText,
  editedNotes,
  isBlankMeta,
  metasOf,
  type Meta,
} from "../../srcs/ledger/record-notes";
import { DECLARATIONS, ledger, record } from "../helpers";

const HUEKE = ledger(DECLARATIONS);

interface Change {
  /** Changes the metadata there is, by its key; `undefined` takes it away. */
  readonly metas?: Readonly<Record<string, string | undefined>>;
  /** Metadata added, each a key and a value. */
  readonly added?: readonly (readonly [string, string])[];
  readonly comments?: string;
}

/** The metadata of a record as a form has it after a change. */
function metasAfter(record: Parameters<typeof metasOf>[0], change: Change): Meta[] {
  const { metas = {}, added = [] } = change;
  return [
    ...metasOf(record).map((m) => {
      if (!(m.key in metas)) return m;
      const value = metas[m.key];
      return value === undefined ? { ...m, key: "", value: "" } : { ...m, value };
    }),
    ...added.map(([key, value]) => ({ key, value })),
  ];
}

/** A record without what ends its line, which a change may leave out. */
const bare = <T extends { readonly trailer?: unknown }>({
  trailer: _trailer,
  ...rest
}: T): Omit<T, "trailer"> => rest;

/** A header and the lines under it, as written after a change. */
function header(text: string, change: Change): string {
  const written = record(`${text}\n`);
  const notes = editedNotes(written, metasAfter(written, change), change.comments);
  return serialize(HUEKE, { ...bare(written), ...notes }).trimEnd();
}

/** The first posting and what is under it, as written after a change. */
function posting(text: string, change: Change): string {
  const written = record(`2026-10-11\n${text}\n    Assets:Cash\n`);
  const [first, ...others] = written.postings;
  if (!first) throw new Error("no posting");
  const edited: PostingData = {
    ...bare(first),
    ...editedNotes(first, metasAfter(first, change), change.comments),
  };
  const lines = serialize(HUEKE, { ...written, postings: [edited, ...others] })
    .trimEnd()
    .split("\n");
  return lines.slice(1, -1).join("\n");
}

const TAXI = `2026-10-11 "Taxi"  ; night
    ; the ride home
    ;; plate: ABC
    ; in the rain
    ;; km: 12`;

describe("commentText and metasOf", () => {
  it("give the comments a line each, the one at the header's end first, and the metadata", () => {
    const written = record(`${TAXI}\n`);
    expect(commentText(written)).toBe("night\nthe ride home\nin the rain");
    expect(metasOf(written).map((m) => [m.key, m.value])).toEqual([
      ["plate", "ABC"],
      ["km", "12"],
    ]);
  });

  it("leave out the comments of breakdown lines", () => {
    const [first] = record(`2026-10-11
    Expenses:Food  120 NTD  ; by card
        ; with Amy
        - Tea  = 120 NTD  ; hot
    Assets:Cash
`).postings;
    expect(first && commentText(first)).toBe("by card\nwith Amy");
  });

  it("are empty for a record without any", () => {
    const written = record("2026-10-11\n");
    expect(commentText(written)).toBe("");
    expect(metasOf(written)).toEqual([]);
  });
});

describe("editedNotes", () => {
  it("leaves notes not changed exactly as written", () => {
    const written = record(`${TAXI}\n`);
    for (const comments of [undefined, commentText(written)]) {
      const notes = editedNotes(written, metasOf(written), comments);
      expect(notes.trailer).toBe(written.trailer);
      expect(notes.lines).toHaveLength(written.lines.length);
      notes.lines.forEach((line, i) => {
        expect(line).toBe(written.lines[i]);
      });
    }
  });

  it.each<readonly [string, Change, string]>([
    [
      "a comment changed stays in its place",
      { comments: "night\nthe way home\nin the rain" },
      TAXI.replace("ride", "way"),
    ],
    [
      "more comments go after the last one",
      { comments: "night\nthe ride home\nin the rain\nlate\nvery" },
      TAXI.replace("in the rain", "in the rain\n    ; late\n    ; very"),
    ],
    [
      "those left over once there are fewer go",
      { comments: "night\nthe ride home" },
      TAXI.replace("    ; in the rain\n", ""),
    ],
    [
      "none is left once emptied, and the metadata stays",
      { comments: "" },
      '2026-10-11 "Taxi"\n    ;; plate: ABC\n    ;; km: 12',
    ],
    [
      "a line between two may be empty",
      { comments: "night\n\nin the rain" },
      TAXI.replace("; the ride home", ";"),
    ],
    [
      "metadata changed stays in its place",
      { metas: { plate: "DEF" } },
      TAXI.replace("ABC", "DEF"),
    ],
    [
      "metadata taken away leaves the rest",
      { metas: { plate: undefined } },
      TAXI.replace("    ;; plate: ABC\n", ""),
    ],
    ["metadata added goes last", { added: [["tip", "20"]] }, `${TAXI}\n    ;; tip: 20`],
    ["one added with nothing in it is not written", { added: [["", ""]] }, TAXI],
  ])("keeps the notes of a header in their places: %s", (_what, change, written) => {
    expect(header(TAXI, change)).toBe(written);
  });

  it("puts one first comment at the header's end, and several under it", () => {
    const bare = '2026-10-11 "Taxi"';
    expect(header(bare, { comments: "night" })).toBe(`${bare}  ; night`);
    expect(header(bare, { comments: "night\nrain" })).toBe(`${bare}\n    ; night\n    ; rain`);
    // Where metadata is there already, the comment goes under it.
    const meta = `${bare}  ;; plate: ABC`;
    expect(header(meta, { comments: "night" })).toBe(`${meta}\n    ; night`);
  });

  it("changes a note at the header's end there, and takes it away", () => {
    const meta = '2026-10-11 "Taxi"  ;; plate: ABC\n    ;; km: 12';
    expect(header(meta, { metas: { plate: "DEF" } })).toBe(meta.replace("ABC", "DEF"));
    expect(header(meta, { metas: { plate: undefined } })).toBe('2026-10-11 "Taxi"\n    ;; km: 12');
  });

  it("keeps a value written over several lines", () => {
    const text = `2026-10-11 "Taxi"
    ;; BankText: TAXI 01
    ;;    ABC 123
    ; night`;
    expect(header(text, { comments: "day" })).toBe(text.replace("night", "day"));
    expect(header(text, { metas: { BankText: "TAXI 02\nDEF" } })).toBe(
      text.replace("TAXI 01", "TAXI 02").replace("ABC 123", "DEF"),
    );
  });

  it("puts what is added to a posting before its breakdown, which stays as written", () => {
    const lines = "        - Tea  = 80 NTD  ; hot\n        - Cake  = 40 NTD";
    const food = "    Expenses:Food  120 NTD";
    expect(posting(`${food}\n${lines}`, { comments: "one\ntwo", added: [["receipt", "12"]] })).toBe(
      `${food}\n        ; one\n        ; two\n        ;; receipt: 12\n${lines}`,
    );
    expect(posting(`${food}\n${lines}`, { comments: "one" })).toBe(`${food}  ; one\n${lines}`);
  });
});

describe("isBlankMeta", () => {
  it("is so only without a key and a value", () => {
    expect(isBlankMeta({ key: "", value: "" })).toBe(true);
    expect(isBlankMeta({ key: "note", value: "" })).toBe(false);
    expect(isBlankMeta({ key: "", value: "x" })).toBe(false);
  });
});
