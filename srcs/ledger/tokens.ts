// Tokens of one line of ledger text, for syntax highlighting only. It is deliberately looser than
// hueke's parser: it colors what a line looks like and never reports errors; the parser's
// diagnostics do that.

type TokenType =
  | "comment"
  | "meta"
  | "key"
  | "string"
  | "time"
  | "keyword"
  | "mark"
  | "anchor"
  | "tag"
  | "entity"
  | "account"
  | "number"
  | "operator";

interface Token {
  readonly from: number;
  readonly to: number; // exclusive
  readonly type: TokenType;
}

/** Keywords that start a declaration, a property or a Balance. */
const KEYWORDS = new Set([
  "absorb",
  "account",
  "account-root",
  "active",
  "alias",
  "allow",
  "balance",
  "budget",
  "cap",
  "cap-group",
  "choice",
  "commodity",
  "count",
  "deny",
  "display-name",
  "due",
  "entity",
  "every",
  "fee",
  "first-period",
  "follows",
  "format",
  "from",
  "include",
  "installment",
  "into",
  "item",
  "map",
  "metadata",
  "method",
  "minimum",
  "module",
  "obligation",
  "option",
  "override",
  "pad",
  "pad-account",
  "paid-by",
  "periodic-rate",
  "precision",
  "primary",
  "principal",
  "rate",
  "rounding",
  "rule",
  "schedule",
  "self",
  "share",
  "skip",
  "source",
  "split",
  "spread",
  "statement",
  "type",
  "until",
]);

const TIME = /^\d{4}(?:-[\dWQH]|\b)[^\s;]*/;
/** `;;`, then the key of a metadata. */
const META = /^(;;\s*)(\p{L}[\p{L}\p{Nd}_-]*):(?=\s|$)/u;
const NUMBER = /^[-+]?(?:\d[\d,._']*|\(.*?\))/;

export function tokens(line: string): Token[] {
  const out: Token[] = [];
  const push = (from: number, to: number, type: TokenType): void => {
    if (to > from) out.push({ from, to, type });
  };
  let i = 0;
  let first = true; // the next word is the first of the line
  let lead = ""; // the line's first word
  let named = false; // the next word is the group ledger's name, after `source <path> as`
  while (i < line.length) {
    const c = line.charAt(i);
    if (c === " " || c === "\t") {
      i++;
      continue;
    }
    const rest = line.slice(i);
    if (c === ";") {
      const [, marks = "", key = ""] = META.exec(rest) ?? [];
      const from = i + marks.length;
      push(i, from, "meta");
      push(from, from + key.length, "key");
      push(from + key.length, line.length, rest.startsWith(";;") ? "meta" : "comment");
      break;
    }
    if (c === '"') {
      const close = line.indexOf('"', i + 1);
      const end = close < 0 ? line.length : close + 1;
      push(i, end, "string");
      i = end;
      first = false;
      continue;
    }
    const word = /^[^\s;"]+/.exec(rest)?.[0] ?? c;
    const end = i + word.length;
    const time = first ? TIME.exec(rest) : null;
    if (first) lead = word;
    if (named) {
      // `as ^<name>` gives the group ledger's transactions a primary tag.
      push(i, end, c === "^" ? "tag" : "anchor");
      named = false;
      i = end;
    } else if (time) {
      push(i, i + time[0].length, "time");
      i += time[0].length;
    } else if (c === "[" && /^\[[^\]]*\]/.test(rest)) {
      const close = line.indexOf("]", i);
      push(i, close + 1, "time");
      i = close + 1;
    } else if (word === "*" || word === "!" || word === "#") {
      push(i, end, "mark");
      i = end;
    } else if (c === "%" && word.length > 1) {
      push(i, end, "anchor");
      i = end;
    } else if ((c === "#" || c === "^") && word.length > 1) {
      push(i, end, "tag");
      i = end;
    } else if (c === "@" && word.length > 1 && word !== "@@") {
      push(i, end, "entity");
      i = end;
    } else if (["@", "@@", "->", "=", "..", "-", "×", "{", "}", "{{", "}}"].includes(word)) {
      push(i, end, "operator");
      i = end;
    } else if (lead === "metadata" && !first) {
      // The key declared, written as one is, whatever it looks like.
      push(i, end, "key");
      i = end;
    } else if (first && KEYWORDS.has(word)) {
      push(i, end, "keyword");
      i = end;
    } else if (word === "pad") {
      push(i, end, "keyword");
      i = end;
    } else if (word === "as" && lead === "source") {
      push(i, end, "keyword");
      named = true;
      i = end;
    } else if (NUMBER.test(rest)) {
      const n = NUMBER.exec(rest)?.[0] ?? word;
      push(i, i + n.length, "number");
      i += n.length;
    } else if (/^\p{L}[^:\s]*:\S/u.test(word)) {
      push(i, end, "account");
      i = end;
    } else i = end;
    first = false;
  }
  return out;
}
