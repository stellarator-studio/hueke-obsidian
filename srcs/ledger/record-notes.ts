// The comments and metadata of a record as a form holds them, and back into the record as
// written: what was there keeps its place, changed or not. Draws nothing.

import type { CommentNote, MetaNote, Note, NoteLine } from "@hueke/hueke";

/** A record's notes as written: its lines, and the note at the end of its first line. */
interface Notes<L> {
  readonly lines: readonly L[];
  readonly trailer?: Note;
}

/** A line under a record: a note, or another kind, such as a breakdown's. */
type Line = NoteLine | { readonly kind: "property" | "breakdown" | "split" | "paid-by" };

/** One metadata of a form; both empty for one taken away, or not typed yet. */
export interface Meta {
  key: string;
  value: string;
  /** The note it started from, whose place it keeps. */
  readonly origin?: MetaNote;
}

/** Whether there is nothing in a metadata, which is then not written. */
export const isBlankMeta = (m: Meta): boolean => m.key === "" && m.value === "";

const noteOf = (line: Line): Note | undefined => (line.kind === "note" ? line.note : undefined);

/** The notes in their order: the one at the first line's end, then those on lines of their own. */
function notesOf(record: Notes<Line>): Note[] {
  return [record.trailer, ...record.lines.map(noteOf)].filter((n) => n !== undefined);
}

/** The metadata written on a record, for a form to change. */
export function metasOf(record: Notes<Line>): Meta[] {
  return notesOf(record)
    .filter((n) => n.kind === "meta")
    .map((note) => ({ key: note.key, value: note.value, origin: note }));
}

const commentsOf = (record: Notes<Line>): CommentNote[] =>
  notesOf(record).filter((n) => n.kind === "comment");

/** The comments written on a record, each a line of the text. */
export const commentText = (record: Notes<Line>): string =>
  commentsOf(record)
    .map((n) => n.text)
    .join("\n");

/**
 * The notes of a record with a form's metadata and, when given, its comments, one a line. What was
 * written is changed in its place. More comments go after the last one written; where there was
 * none, one alone goes at the end of the first line, and several on lines under it. New metadata
 * goes after the notes, before a breakdown.
 */
export function editedNotes<L extends { readonly kind: string }>(
  record: Notes<L | NoteLine>,
  metas: readonly Meta[],
  comments?: string,
): { lines: (L | NoteLine)[]; trailer?: Note } {
  const written = commentsOf(record as Notes<Line>);
  const texts = comments === undefined || comments === "" ? [] : comments.split("\n");
  /** A note as the form holds it now; none once taken away. */
  const now = (note: Note): Note | undefined => {
    if (note.kind === "comment") {
      if (comments === undefined) return note;
      const text = texts[written.indexOf(note)];
      if (text === undefined) return undefined;
      return text === note.text ? note : { kind: "comment", text };
    }
    const meta = metas.find((m) => m.origin === note);
    if (!meta) return note;
    if (isBlankMeta(meta)) return undefined;
    const { key, value } = meta;
    return key === note.key && value === note.value ? note : { kind: "meta", key, value };
  };
  const line = (note: Note): NoteLine => ({ kind: "note", note });
  const asNote = (l: L | NoteLine): Note | undefined => noteOf(l as Line);
  const lines: (L | NoteLine)[] = [];
  /** Where a further comment goes: after the last one written on a line. */
  let after = 0;
  for (const l of record.lines) {
    const note = asNote(l);
    const kept = note && now(note);
    if (note === undefined || kept === note) lines.push(l);
    else if (kept) lines.push(line(kept));
    if (note?.kind === "comment") after = lines.length;
  }
  let trailer = record.trailer && now(record.trailer);
  const more = texts.slice(written.length).map((text): CommentNote => ({ kind: "comment", text }));
  const [only, ...rest] = more;
  if (only && rest.length === 0 && written.length === 0 && !trailer) trailer = only;
  else lines.splice(after, 0, ...more.map(line));
  const added = metas
    .filter((m) => m.origin === undefined && !isBlankMeta(m))
    .map(({ key, value }) => line({ kind: "meta", key, value }));
  const first = lines.findIndex((l) => l.kind !== "note" && l.kind !== "property");
  lines.splice(first < 0 ? lines.length : first, 0, ...added);
  return { lines, ...(trailer && { trailer }) };
}
