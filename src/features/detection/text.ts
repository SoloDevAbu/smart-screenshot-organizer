/** A piece of the text that was recognized as something. `start` and `end` are positions in it. */
export interface Span {
  start: number;
  end: number;
}

/** Blanks out found pieces, so that for example the digits of a link are not read as a phone number. */
export function blank(text: string, spans: readonly Span[]): string {
  let result = text;
  for (const { start, end } of spans) {
    // A character that no detector accepts, so nothing is matched across the gap either.
    result = result.slice(0, start) + '\uFFFC'.repeat(end - start) + result.slice(end);
  }
  return result;
}

/** The text just before a position that may name it: its own line, or the line above it. */
export function before(text: string, position: number): string {
  const line = text.lastIndexOf('\n', position - 1) + 1;
  const own = text.slice(Math.max(line, position - 40), position);
  if (/[\p{L}\p{N}]/u.test(own) || line === 0) return own;
  const previous = text.lastIndexOf('\n', line - 2) + 1;
  return text.slice(Math.max(previous, line - 41), position);
}

export const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
