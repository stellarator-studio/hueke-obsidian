// The ID, entities and tags of a transaction or a posting as a form holds them, each kind a text
// of words without its sigil, and back into the record as written. Draws nothing.

import { parse, type Reference, type TagData, type TransactionData } from "@hueke/hueke";

/** What a record names itself and others by; a posting has no primary tag. */
export type Names = Pick<TransactionData, "anchor" | "refs" | "primaryTag" | "tags">;

/** The same as a form holds it: `trip`, `NAT payer:acme`, `food`, `travel refund:t_taxi`. */
export interface Words {
  anchor: string;
  entities: string;
  primary: string;
  tags: string;
}

export const noWords = (): Words => ({ anchor: "", entities: "", primary: "", tags: "" });

export const wordsIn = (text: string): string[] => text.split(/\s+/).filter((w) => w !== "");

/** A tag as written without its sigil: `travel`, `refund:t_taxi`, `shared:trip:t1`. */
function tagText(x: TagData): string {
  const scope = x.scope === undefined || x.scope === "tag" ? "" : `${x.scope}:`;
  const module = x.ref.module === undefined ? "" : `${x.ref.module}:`;
  return `${scope}${module}${periodText(x.ref)}`;
}

const periodText = (x: TagData["ref"]): string =>
  x.period === undefined ? x.name : `${x.name}/${x.period}`;

/** A plain tag, which says something of a record; one of another scope names another record. */
export function isPlainTag(x: TagData): boolean {
  return (
    (x.scope === undefined || x.scope === "tag") &&
    x.ref.scope === undefined &&
    x.ref.module === undefined &&
    x.ref.period === undefined
  );
}

/** What a record is written with, for a form to change. */
export function wordsOf(record: Names): Words {
  return {
    anchor: record.anchor ? periodText(record.anchor) : "",
    entities: record.refs.join(" "),
    primary: record.primaryTag ? tagText(record.primaryTag) : "",
    tags: record.tags.map(tagText).join(" "),
  };
}

/** A header with values of one kind alone, for Core to read; none without any. */
export function wordsRecord(sigil: "%" | "@" | "^" | "#", text: string): string | undefined {
  const words = wordsIn(text);
  if (words.length === 0) return undefined;
  return ["2000-01-01", ...words.map((w) => `${sigil}${w}`)].join(" ");
}

/**
 * The names as a form holds them now: a kind not changed stays as `written`, and what is typed is
 * read by Core as it reads a transaction's header. What Core cannot read throws, with its message,
 * or with `lost` where it finds no header, or something else than the words typed: a `;` would
 * start a comment, and a quote a description, which take the words after them.
 */
export function editedNames(words: Words, written: Names | undefined, lost: string): Names {
  const from = written ?? { refs: [], tags: [] };
  const shown = wordsOf(from);
  if (JSON.stringify(shown) === JSON.stringify(words)) return namesOf(from);
  const changed = (kind: keyof Words): string => (shown[kind] === words[kind] ? "" : words[kind]);
  const [anchors, entities, primaries, tags] = [
    wordsIn(changed("anchor")),
    wordsIn(changed("entities")),
    wordsIn(changed("primary")),
    wordsIn(changed("tags")),
  ];
  const head = [
    "2000-01-01",
    ...anchors.map((w) => `%${w}`),
    ...entities.map((w) => `@${w}`),
    ...primaries.map((w) => `^${w}`),
    ...tags.map((w) => `#${w}`),
  ];
  const read = parse("form.hueke", `${head.join(" ")}\n`);
  const [problem] = read.diagnostics;
  if (problem) throw new Error(problem.message);
  const item = read.items[0];
  if (
    item?.kind !== "transaction" ||
    item.trailer !== undefined ||
    item.description !== undefined ||
    (item.anchor ? 1 : 0) !== anchors.length ||
    item.refs.length !== entities.length ||
    (item.primaryTag ? 1 : 0) !== primaries.length ||
    item.tags.length !== tags.length
  )
    throw new Error(lost);
  const now = (kind: keyof Words): Names => (shown[kind] === words[kind] ? from : item);
  const { anchor } = now("anchor");
  const { primaryTag } = now("primary");
  return namesOf({
    refs: now("entities").refs,
    tags: now("tags").tags,
    ...(anchor && { anchor }),
    ...(primaryTag && { primaryTag }),
  });
}

/** The names of a record alone, without the rest of it. */
const namesOf = ({ anchor, refs, primaryTag, tags }: Names): Names => ({
  ...(anchor && { anchor }),
  refs,
  ...(primaryTag && { primaryTag }),
  tags,
});

/** A reference as written without its `@`: `NAT`, or `payer:acme` with a role. */
export function referenceOf(text: string): Reference {
  const at = text.indexOf(":");
  return at < 0
    ? { role: "person", entity: text }
    : { role: text.slice(0, at), entity: text.slice(at + 1) };
}
