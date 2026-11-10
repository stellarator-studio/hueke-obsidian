// Reading back data saved by an earlier run, such as a view's state or the settings. It may be any
// JSON, written by an older version, or nothing; whatever does not fit takes the default given.

/** The fields of saved data, none when it is not an object. */
export function savedObject(data: unknown): Readonly<Record<string, unknown>> {
  return typeof data === "object" && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : {};
}

/** A text field, if it is text and matches `pattern` when one is given. */
export function savedText(
  data: Readonly<Record<string, unknown>>,
  key: string,
  fallback: string,
  pattern?: RegExp,
): string {
  const value = data[key];
  return typeof value === "string" && (pattern?.test(value) ?? true) ? value : fallback;
}

/** A count, such as how many days a timeline has drawn: a whole number, at least 0. */
export function savedCount(data: Readonly<Record<string, unknown>>, key: string): number {
  const value = data[key];
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}
