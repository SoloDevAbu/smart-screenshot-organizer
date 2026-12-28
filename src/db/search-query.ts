/**
 * Turns what a person types into a safe FTS5 query: every word must match, and each may be
 * unfinished. Quoting each word keeps FTS5 operators in the input from being run.
 */
export function toFtsQuery(input: string): string | null {
  const words = input.normalize('NFKC').match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!words) return null;
  return words.map((word) => `"${word}"*`).join(' ');
}
