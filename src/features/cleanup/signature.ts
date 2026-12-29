/** What the comparison needs from one screenshot. Small, because a whole library is in memory. */
export interface Signature {
  /** The two halves of the perceptual hash. */
  high: number;
  low: number;
  /** Height divided by width. */
  ratio: number;
  /** The different words as numbers, in ascending order. */
  words: Int32Array;
  /** Only screenshots that share one of these can be similar. */
  keys: string[];
}

/** With fewer words than this, only the picture itself can tell. */
const ENOUGH_WORDS = 5;

/**
 * Bits that may differ. Tried on rendered screens: a smaller, recompressed copy differs in up to 8.
 * But different screens of one app often differ in only 2 to 6, so the text has to agree as well.
 */
const MAX_BITS_WITH_TEXT = 10;
const MAX_BITS_WITHOUT_TEXT = 3;

/** An almost plain image has nearly the same hash as any other one. */
const MIN_DETAIL = 8;

/** Share of all words that both must have. */
const MIN_SHARED_WORDS = 0.8;

/** The aspect ratio may differ by this share, because of rounding in smaller copies. */
const RATIO_TOLERANCE = 0.02;

/** One word of the phone's status bar: clock, battery or signal. New in every screenshot. */
const STATUS_WORD =
  /^[^\p{L}\p{N}\p{Sc}]*(?:(?:\d{1,2}:\d{2}|100|\d{1,2}|[345]g|lte|vo\s?lte|vowifi|wi-?fi|am|pm)[^\p{L}\p{N}\p{Sc}]*)?$/iu;
/** A bare number is only a battery level next to one of these. Alone it can be an amount. */
const STATUS_SIGN = /\d:\d{2}|\d\s?%|[345]g\b|lte\b|wi-?fi\b/iu;
/** Text recognition may read the status bar as more than one line. */
const STATUS_LINES = 3;

const isStatusLine = (line: string) =>
  STATUS_SIGN.test(line) && line.split(/\s+/).every((word) => STATUS_WORD.test(word));

/** "5 min ago" changes although the content is the same. */
const RELATIVE_TIME =
  /\b\d{1,2}\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\sago\b/giu;

/** Rounds and words per round of the shortcut in `wordKeys`. */
const ROUNDS = 6;
const WORDS_PER_ROUND = 3;

const isDigit = (code: number) => code >= 48 && code <= 57;
/** Letters of every language, but not the signs and currency symbols from U+2000 to U+2BFF. */
const isLetter = (code: number) =>
  (code >= 97 && code <= 122) || (code >= 0xc0 && (code < 0x2000 || code > 0x2bff));
/** Characters that can be inside a number: 1,250.00 or 10:31 or 05-12-26. */
const isInNumber = (code: number) => (code >= 44 && code <= 47) || code === 58;

/** A refund and a charge, or dollars and euros, are not the same number. */
const SIGN = /[+\-\u2212\p{Sc}][+\-\u2212\p{Sc} ]*$/u;

/**
 * The different words of a text as numbers in ascending order, and those with a digit as they are.
 * A loop instead of a pattern, because patterns are slow in the engine that runs on phones.
 */
function readWords(text: string): { words: Int32Array; numbers: string[] } {
  const words = new Set<number>();
  const numbers = new Set<string>();
  let start = -1;
  let hash = 0;
  let hasDigit = false;
  for (let i = 0; i <= text.length; i += 1) {
    const code = i < text.length ? text.charCodeAt(i) : 32;
    const digit = isDigit(code);
    if (
      digit ||
      isLetter(code) ||
      (start >= 0 && isInNumber(code) && isDigit(text.charCodeAt(i + 1)))
    ) {
      if (start < 0) {
        start = i;
        hash = 0x811c9dc5;
        hasDigit = false;
      }
      hash = Math.imul(hash ^ code, 0x01000193);
      hasDigit ||= digit;
    } else if (start >= 0) {
      words.add(hash | 0);
      if (hasDigit) {
        const sign = SIGN.exec(text.slice(Math.max(0, start - 3), start))?.[0].replaceAll(' ', '');
        numbers.add((sign ?? '') + text.slice(start, i));
      }
      start = -1;
    }
  }
  return { words: Int32Array.from(words).sort(), numbers: [...numbers].sort() };
}

/**
 * Keys for texts without any number, which would otherwise all have to be compared with each other.
 * Each round puts the words in another order and takes the first one, three times per key. Texts that
 * share 80% of their words get the same key in at least one round 99 times out of 100, and unlike
 * texts almost never do.
 */
function wordKeys(words: Int32Array): string[] {
  const keys: string[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    let key = `~${round}`;
    for (let part = 1; part <= WORDS_PER_ROUND; part += 1) {
      const factor = Math.imul(round * WORDS_PER_ROUND + part, 0x9e3779b1) | 1;
      let first = 0x7fffffff;
      for (const word of words) {
        const mixed = Math.imul(word ^ (word >>> 15), factor);
        const place = mixed ^ (mixed >>> 13);
        if (place < first) first = place;
      }
      key += ` ${first}`;
    }
    keys.push(key);
  }
  return keys;
}

function contentOf(text: string): string {
  const lines = text.split('\n');
  let start = 0;
  while (start < STATUS_LINES && isStatusLine(lines[start] ?? '')) start += 1;
  const content = lines.slice(start).join('\n').toLowerCase();
  return content.includes(' ago') ? content.replace(RELATIVE_TIME, ' ') : content;
}

function countBits(value: number): number {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Null when nothing about the screenshot is distinct enough to compare. */
export function signatureOf(row: {
  phash: string;
  text: string;
  width: number;
  height: number;
}): Signature | null {
  const { phash, text, width, height } = row;
  if (!/^[0-9a-f]{16}$/.test(phash) || width <= 0 || height <= 0) return null;
  const high = parseInt(phash.slice(0, 8), 16) | 0;
  const low = parseInt(phash.slice(8), 16) | 0;
  const { words, numbers } = readWords(contentOf(text));
  const base = { high, low, ratio: height / width, words };
  if (words.length >= ENOUGH_WORDS) {
    // Two receipts can differ in the amount only. So every number has to be the same.
    return { ...base, keys: numbers.length > 0 ? [numbers.join(' ')] : wordKeys(words) };
  }
  const detail = countBits(high) + countBits(low);
  if (detail < MIN_DETAIL || detail > 64 - MIN_DETAIL) return null;
  // With at most 3 different bits, one of the four quarters is always the same.
  return { ...base, keys: [0, 4, 8, 12].map((at) => `#${at} ${phash.slice(at, at + 4)}`) };
}

/** Whether two sorted lists have enough in common. Stops as soon as the answer is certain. */
function shareWords(a: Int32Array, b: Int32Array): boolean {
  const total = a.length + b.length;
  if (total === 0) return true;
  // shared / (total - shared) >= MIN, solved for the words that may be in one list only.
  let missesLeft =
    total - 2 * Math.ceil((MIN_SHARED_WORDS * total) / (1 + MIN_SHARED_WORDS) - 1e-9);
  if (Math.abs(a.length - b.length) > missesLeft) return false;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const left = a[i] as number;
    const right = b[j] as number;
    if (left <= right) i += 1;
    if (right <= left) j += 1;
    if (left !== right) {
      missesLeft -= 1;
      if (missesLeft < 0) return false;
    }
  }
  return a.length - i + b.length - j <= missesLeft;
}

export function areSimilar(a: Signature, b: Signature): boolean {
  if (Math.abs(a.ratio - b.ratio) > RATIO_TOLERANCE * a.ratio) return false;
  const hasText = a.words.length >= ENOUGH_WORDS && b.words.length >= ENOUGH_WORDS;
  const limit = hasText ? MAX_BITS_WITH_TEXT : MAX_BITS_WITHOUT_TEXT;
  if (countBits(a.high ^ b.high) + countBits(a.low ^ b.low) > limit) return false;
  return shareWords(a.words, b.words);
}
