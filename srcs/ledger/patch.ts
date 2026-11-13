// Applying Core's text patches to a file's text (hueke docs/core/ledger.md, "Text patches"). The
// platform reads the file, applies them here and writes the result; Core never writes files.

import type { TextPatch } from "@hueke/hueke";

/**
 * The text with every patch applied, last first so each one's offsets stay valid; undefined when
 * the text is no longer `base`, the module's text the patches were made from: then none is
 * applied. Each patch's `expect` alone would miss a change elsewhere, as an insertion expects
 * nothing, so the whole text is compared.
 */
export function applyPatches(
  text: string,
  base: string,
  patches: readonly TextPatch[],
): string | undefined {
  if (text !== base) return undefined;
  const sorted = [...patches].sort((a, b) => a.start - b.start);
  if (sorted.some((p) => p.end > text.length || text.slice(p.start, p.end) !== p.expect))
    return undefined;
  let out = text;
  for (const p of sorted.reverse()) out = out.slice(0, p.start) + p.text + out.slice(p.end);
  return out;
}
