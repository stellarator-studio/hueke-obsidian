// Records and lines as Core writes them, for what the forms write and what is only tried on Core.

import type { PropertyLine, TransactionData } from "@hueke/hueke";

/** A property of a declaration: `display-name Lunch`. */
export const property = (key: string, value: string): PropertyLine => ({
  kind: "property",
  key,
  value,
});

/** A transaction with nothing but the metadata `key: value`, to see how Core takes it. */
export const metaRecord = (key: string, value: string): TransactionData => ({
  kind: "transaction",
  effective: "2000-01-01",
  refs: [],
  tags: [],
  lines: [{ kind: "note", note: { kind: "meta", key, value } }],
  postings: [],
});
