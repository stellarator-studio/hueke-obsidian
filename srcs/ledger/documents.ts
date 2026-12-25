// Metadata that names a file kept with a record, such as a receipt or a bank's statement: the
// built-in `document`, or a key declared as a `file` (`metadata.ts`). Its value is a path, read as
// the paths of `include` are (hueke docs/core/modules.md, "Paths"), or a web address. Core keeps
// it as text; which file it is, and how it opens, is the platform's.

import { resolvePath } from "@hueke/hueke";

export type DocumentTarget = { readonly path: string } | { readonly url: string };

/** What a document written in the module at `source` names; nothing when it is neither. */
export function documentTarget(source: string, value: string): DocumentTarget | undefined {
  if (value.includes("\n")) return undefined;
  // As Core reads one (hueke docs/core/metadata.md, "Metadata types").
  if (/^https?:\/\/\S+$/.test(value)) return { url: value };
  const resolved = resolvePath(source, value);
  return "path" in resolved ? { path: resolved.path } : undefined;
}

/** How the module at `source` writes the path of a file: relative to its own folder. */
export function documentPath(source: string, path: string): string {
  const from = source.split("/").slice(0, -1);
  const to = path.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const written = [...from.slice(shared).map(() => ".."), ...to.slice(shared)].join("/");
  // A name that starts as a web address does would be read as one.
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(written) ? `./${written}` : written;
}

/**
 * A document written in the module at `from` as the one at `to` writes it, when it names a file
 * there is; anything else as it is.
 */
export function movedDocument(
  from: string,
  to: string,
  value: string,
  exists: (path: string) => boolean,
): string {
  const target = documentTarget(from, value);
  if (!target || !("path" in target) || !exists(target.path)) return value;
  const there = documentTarget(to, value);
  // Read the same from both, it stays as written.
  return there && "path" in there && there.path === target.path
    ? value
    : documentPath(to, target.path);
}
