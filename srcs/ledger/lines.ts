// Lines as Core writes them, for the forms.

import type { PropertyLine } from "@hueke/hueke";

/** A property of a declaration: `display-name Lunch`. */
export const property = (key: string, value: string): PropertyLine => ({
  kind: "property",
  key,
  value,
});
