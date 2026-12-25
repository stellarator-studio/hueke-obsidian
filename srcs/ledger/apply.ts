// Applying one write to the ledger files, and putting it back: Core's text patches to several files
// go in together or not at all, and each file only while its text is the one expected. The platform
// gives the files; nothing here knows how it keeps them.

import { applyPatches } from "./patch";
import type { FileEdit } from "./write";

/** How a write reaches the files of a platform; `F` is its own handle of a file. */
export interface TextFiles<F> {
  /** The file at a path, if there is one. */
  find(path: string): F | undefined;
  /** A file's text now, not one kept from before; rejects when it cannot be read. */
  read(file: F): Promise<string>;
  /** Writes what `change` makes of the file's text at that moment, with nothing in between. */
  process(file: F, change: (text: string) => string): Promise<unknown>;
}

/** A file a write changed: its text before, and as written. */
export interface Written<F> {
  readonly file: F;
  readonly before: string;
  readonly after: string;
}

/**
 * Applies the edits as one write: each file's text is read and checked first, and only when none
 * has changed are they written, each again against its text at that moment. When one changes in
 * between, or cannot be written, those written are put back. Undefined when nothing is applied.
 */
export async function applyEdits<F>(
  files: TextFiles<F>,
  edits: readonly FileEdit[],
): Promise<readonly Written<F>[] | undefined> {
  const ready: Written<F>[] = [];
  for (const { path, base, patches } of edits) {
    const file = files.find(path);
    if (file === undefined) return undefined;
    const after = applyPatches(await files.read(file), base, patches);
    if (after === undefined) return undefined;
    ready.push({ file, before: base, after });
  }
  const written: Written<F>[] = [];
  for (const x of ready) {
    if (!(await replace(files, x.file, x.before, x.after))) {
      await restore(files, written);
      return undefined;
    }
    written.push(x);
  }
  return written;
}

/**
 * Puts files back as they were before a write, only when all are still as written; true when every
 * one was.
 */
export async function restore<F>(
  files: TextFiles<F>,
  written: readonly Written<F>[],
): Promise<boolean> {
  const now = await Promise.all(written.map((x) => reads(files, x.file, x.after)));
  let all = now.every((same) => same);
  if (all)
    for (const { file, before, after } of written)
      all = (await replace(files, file, after, before)) && all;
  return all;
}

/**
 * Writes a text over the one a file is expected to have; false when the file has another, or
 * could not be written, unless the text got there all the same.
 */
async function replace<F>(
  files: TextFiles<F>,
  file: F,
  before: string,
  after: string,
): Promise<boolean> {
  const found: string[] = [];
  try {
    await files.process(file, (text) => {
      found.push(text);
      return text === before ? after : text;
    });
    return found.at(-1) === before;
  } catch {
    return reads(files, file, after);
  }
}

/** Whether a file has a text now; not when it cannot be read, as once it is deleted. */
async function reads<F>(files: TextFiles<F>, file: F, text: string): Promise<boolean> {
  try {
    return (await files.read(file)) === text;
  } catch {
    return false;
  }
}
