// Taigi is written two ways: in Han characters and in romanization (Tâi-lô); the setting chooses
// one. Each message is written both ways, side by side, and the two line up syllable by syllable:
// one Han character to one syllable, while placeholders, Latin words such as "Hueke" and numbers
// are the same on both sides and punctuation does not count. A test checks that every message
// does, which catches one side changed without the other.

import type { Messages } from "./en";

type MessageKey = keyof Messages;

/** A message in Han characters and in romanization. */
export interface Written {
  readonly hani: string;
  readonly latn: string;
}

/** Every message written both ways. */
export type Bilingual = Readonly<Record<MessageKey, Written>>;

export type Script = keyof Written;

/** The messages in one script. */
export function inScript(messages: Bilingual, script: Script): Messages {
  const entries = Object.entries(messages).map(([key, w]) => [key, w[script]]);
  return Object.fromEntries(entries) as Messages;
}

const HAN = /^\p{Script=Han}$/u;
const SYLLABLE = /^\p{Script=Latin}/u;
const HANI_UNITS = /\{\w+\}|\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}])+/gu;
// Tone marks are combining marks; hyphens join syllables into words.
const LATN_UNITS = /\{\w+\}|[\p{L}\p{N}\p{M}]+/gu;

/**
 * The Han text's units paired with the romanization's, in order: a Han character with its
 * syllable, anything else with itself. Undefined when the two do not line up.
 */
export function aligned(w: Written): readonly (readonly [string, string])[] | undefined {
  const hani = w.hani.match(HANI_UNITS) ?? [];
  const latn = w.latn.match(LATN_UNITS) ?? [];
  if (hani.length !== latn.length) return undefined;
  const pairs = hani.map((h, i) => [h, latn[i] ?? ""] as const);
  const fits = pairs.every(([h, l]) =>
    HAN.test(h) ? SYLLABLE.test(l) : h.toLowerCase() === l.toLowerCase(),
  );
  return fits ? pairs : undefined;
}
