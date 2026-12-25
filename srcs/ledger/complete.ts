// What the text of a ledger wants at the cursor while it is typed: a name of which kind, and how
// much of it is there. As the highlighting, it goes by what a line looks like (hueke
// docs/dsl/lexical.md, "Line classes") and is looser than hueke's parser.

import { DECLARATIONS, isKeyword, META_KEY } from "./tokens";

type NameKind = "account" | "commodity" | "entity" | "tag" | "primary";

/** What is typed at the cursor: a name, a metadata key, or a value of one. */
export type Completion = (
  { readonly kind: NameKind | "metaKey" } | { readonly kind: "metaValue"; readonly key: string }
) & {
  /** Where it starts in its line, after a sigil. */
  readonly from: number;
  /** Where it ends: of a name, past the cursor when that is within it. */
  readonly to: number;
  /** What there is of it up to the cursor. */
  readonly query: string;
};

/** The declarations with postings under them. */
const TEMPLATES = new Set(["schedule", "installment", "rule"]);
/** The properties whose value is text, where a sigil is only a character. */
const TEXTS = new Set(["alias", "choice", "display-name", "format"]);
/** The properties that take an amount. */
const AMOUNTS = new Set(["principal", "fee"]);

const NUMBER = String.raw`-?(?:\d[\d.,'_]*|\([^;"]*\))`;
const NAME = String.raw`(\p{L}\S*)$`;

const KEY = new RegExp(`^;;\\s*(${META_KEY})$`, "u");
const VALUE = new RegExp(`^;;\\s*(${META_KEY}):\\s+(.*)$`, "u");
/** The rest of a name the cursor is within; a `:` goes on with it only between two parts. */
const REST = /^(?:[^\s;:"[\]{}]|:(?=[^\s;:"[\]{}]))*/;
/** A line of metadata, or one that continues it. */
const META_LINE = /^\s*;;\s*\S/;
const META_START = new RegExp(`^\\s*;;\\s*${META_KEY}:(?:\\s|$)`, "u");

const ENTITY = /^@(?:[\p{L}_][\p{L}\p{Nd}_-]*:)?([^\s:@]*)$/u;
const POSTING_ACCOUNT = new RegExp(`^\\s+(?:\\*\\s*)?${NAME}`, "u");
const OTHER_ACCOUNTS = [
  new RegExp(`\\s->\\s+${NAME}`, "u"),
  new RegExp(`^\\s*(?:option\\s+)?pad-account\\s+${NAME}`, "u"),
  new RegExp(`^\\s*\\d\\S*\\s+balance\\s+${NAME}`, "u"),
  new RegExp(`^\\s*override\\s+\\S+\\s+posting\\s+${NAME}`, "u"),
];
const COMMODITIES = [
  new RegExp(`^\\s*primary\\s+${NAME}`, "u"),
  new RegExp(`^\\s*\\d\\S*\\s+price\\s+${NAME}`, "u"),
  new RegExp(`^\\s*map\\s+commodity\\s+\\S+\\s+->\\s+${NAME}`, "u"),
  new RegExp(
    `^\\s*override\\s+\\S+\\s+(?:amount|interest|fee|posting\\s+\\S+)\\s+${NUMBER}\\s+${NAME}`,
    "u",
  ),
];
const AFTER_NUMBER = new RegExp(`[\\s{]${NUMBER}\\s+${NAME}`, "u");
/** In a breakdown only a price or a total is an amount; a quantity's unit is a word of its own. */
const AFTER_FIGURE = new RegExp(`[*×=]\\s*${NUMBER}\\s+${NAME}`, "u");
/** What a shared account says of its group ledger, whose names are not this ledger's. */
const OF_GROUP = /^\s*(?:self|map)\s+@\S*$/;
/** A date line whose rest has amounts, unlike a transaction's header. */
const DATED = /^\s*\d\S*\s+(?:balance|price)\s/;

/**
 * What is wanted at column `ch` of a line, or nothing where no name goes; `lineAt` gives the lines
 * of the text, as what a line may hold depends on those above it.
 */
export function completionAt(
  lineAt: (line: number) => string,
  line: number,
  ch: number,
): Completion | undefined {
  const whole = lineAt(line);
  const text = whole.slice(0, ch);
  const named = <K extends NameKind | "metaKey">(kind: K, query: string) => ({
    kind,
    from: ch - query.length,
    to: ch + (REST.exec(whole.slice(ch))?.[0].length ?? 0),
    query,
  });
  const trailer = trailerOf(text);
  if (trailer === "string") return undefined;
  if (trailer !== undefined) {
    const column = trailer + 2 + (/^\s*/.exec(text.slice(trailer + 2))?.[0].length ?? 0);
    if (text.slice(0, trailer).trim() === "" && continues(lineAt, line, column)) return undefined;
    const rest = text.slice(trailer);
    const [, key] = KEY.exec(rest) ?? [];
    if (key !== undefined) return named("metaKey", key);
    const [, of, value] = VALUE.exec(rest) ?? [];
    return of === undefined || value === undefined
      ? undefined
      : { kind: "metaValue", key: of, from: ch - value.length, to: ch, query: value };
  }
  /** What the first of the patterns that fits has of a name. */
  const found = (patterns: readonly RegExp[]): string | undefined => {
    for (const p of patterns) {
      const query = p.exec(text)?.[1];
      if (query !== undefined) return query;
    }
    return undefined;
  };

  const word = /\S*$/.exec(text)?.[0] ?? "";
  const first = firstWord(text) ?? "";
  if (OF_GROUP.test(text)) return undefined;
  // A sigil starts no line, and is only a character in a breakdown's name or a text.
  if (text.trim() !== word && !first.startsWith("-") && !TEXTS.has(first)) {
    if (word.startsWith("#")) return named("tag", word.slice(1));
    if (word.startsWith("^")) return named("primary", word.slice(1));
    const entity = ENTITY.exec(word)?.[1];
    if (entity !== undefined) return named("entity", entity);
  }
  // Without an indent it is a declaration that is typed.
  const posting = POSTING_ACCOUNT.exec(text)?.[1];
  if (posting !== undefined)
    return takesPostings(lineAt, line) ? named("account", posting) : undefined;
  const commodity = found([...COMMODITIES, ...amountsIn(text)]);
  if (commodity !== undefined) return named("commodity", commodity);
  const account = found(OTHER_ACCOUNTS);
  return account === undefined ? undefined : named("account", account);
}

/** How a commodity after a number is told in a line, by what the line is; none without amounts. */
function amountsIn(text: string): readonly RegExp[] {
  const first = firstWord(text);
  if (first === undefined) return [];
  if (first.startsWith("-")) return [AFTER_FIGURE];
  if (/^\d/.test(first)) return DATED.test(text) ? [AFTER_NUMBER] : [];
  return !isKeyword(first) || AMOUNTS.has(first) ? [AFTER_NUMBER] : [];
}

const firstWord = (text: string): string | undefined => /^\s*([^\s;"]+)/.exec(text)?.[1];

/** Where the first `;` outside quotes is, or that the text ends within a string. */
function trailerOf(text: string): number | "string" | undefined {
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (c === ";" && !quoted) return i;
  }
  return quoted ? "string" : undefined;
}

/** Whether a posting can stand on a line, by the record above it. */
function takesPostings(lineAt: (line: number) => string, line: number): boolean {
  for (let n = line - 1; n >= 0; n--) {
    const above = lineAt(n);
    const first = firstWord(above);
    if (first === undefined) continue;
    if (/^\d/.test(first)) return !DATED.test(above);
    if (DECLARATIONS.has(first)) return TEMPLATES.has(first);
  }
  return false;
}

/**
 * Whether a `;;` line whose text starts at `column` continues the metadata above it, by standing
 * further right than its key (hueke docs/dsl/lexical.md, "Comments and metadata").
 */
function continues(lineAt: (line: number) => string, line: number, column: number): boolean {
  let first = line;
  while (first > 0 && META_LINE.test(lineAt(first - 1))) first--;
  let key: number | undefined;
  for (let n = first; n < line; n++) {
    const text = lineAt(n);
    const at = /^\s*;;\s*/.exec(text)?.[0].length ?? 0;
    if (key === undefined || at <= key) key = META_START.test(text) ? at : undefined;
  }
  return key !== undefined && column > key;
}
