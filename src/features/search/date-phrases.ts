import {
  fullYear,
  isRealDate,
  MONTH_PATTERN,
  monthIndex,
  readNumericDate,
} from '@/features/detection/dates';
import { findAll } from '@/features/detection/text';

export interface DateRange {
  /** Milliseconds since 1970. `to` is not included. */
  from: number;
  to: number;
  label: string;
}

export interface DatePhrase {
  start: number;
  end: number;
  range: DateRange;
  /** "last week" only means a time. "December 2026" may also be a text in the screenshot. */
  isRelative: boolean;
}

const PHRASE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?<near>today|yesterday)|(?<which>this|last) (?<unit>week|month|year)` +
    `|last (?<days>\\d{1,3}) days` +
    `|(?<day>\\d{1,2})(?:st|nd|rd|th)? (?<monthAfter>${MONTH_PATTERN})(?: (?<yearAfter>\\d{4}))?` +
    `|(?<monthBefore>${MONTH_PATTERN}) (?<dayAfter>\\d{1,2})(?:st|nd|rd|th)?(?:,? (?<yearLast>\\d{4}))?` +
    `|(?<month>${MONTH_PATTERN}) (?<monthYear>\\d{4})` +
    '|(?<monthOnly>january|february|march|april|june|july|august|september|october|november|december)' +
    '|(?<isoYear>\\d{4})-(?<isoMonth>\\d{1,2})-(?<isoDay>\\d{1,2})' +
    '|(?<first>\\d{1,2})(?<mark>[-/.])(?<second>\\d{1,2})\\k<mark>(?<numericYear>\\d{4}|\\d{2})' +
    '|(?<year>20\\d{2}))(?![\\p{L}\\p{N}])',
  'giu',
);

const format = (from: Date, options: Intl.DateTimeFormatOptions) =>
  from.toLocaleDateString('en', options);

function span(from: Date, to: Date, label: string): DateRange {
  return { from: from.getTime(), to: to.getTime(), label };
}

function dayRange(year: number, month: number, day: number): DateRange | null {
  if (!isRealDate(year, month, day)) return null;
  const from = new Date(year, month, day);
  const label = format(from, { day: 'numeric', month: 'long', year: 'numeric' });
  return span(from, new Date(year, month, day + 1), label);
}

function monthRange(year: number, month: number): DateRange {
  const from = new Date(year, month, 1);
  return span(from, new Date(year, month + 1, 1), format(from, { month: 'long', year: 'numeric' }));
}

function relativeRange(part: Record<string, string | undefined>, now: Date): DateRange | null {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const near = part.near?.toLowerCase();
  if (near) {
    const back = near === 'today' ? 0 : 1;
    return span(new Date(year, month, day - back), new Date(year, month, day - back + 1), near);
  }
  if (part.days) {
    const label = `last ${part.days} days`;
    return span(
      new Date(year, month, day - Number(part.days) + 1),
      new Date(year, month, day + 1),
      label,
    );
  }
  if (!part.which || !part.unit) return null;
  const back = part.which.toLowerCase() === 'last' ? 1 : 0;
  const unit = part.unit.toLowerCase();
  const label = `${part.which.toLowerCase()} ${unit}`;
  if (unit === 'year')
    return span(new Date(year - back, 0, 1), new Date(year - back + 1, 0, 1), label);
  if (unit === 'month') {
    return span(new Date(year, month - back, 1), new Date(year, month - back + 1, 1), label);
  }
  const monday = day - ((now.getDay() + 6) % 7) - back * 7;
  return span(new Date(year, month, monday), new Date(year, month, monday + 7), label);
}

function namedRange(
  part: Record<string, string | undefined>,
  now: Date,
  dayFirst: boolean,
): DateRange | null {
  const [year, month] = [now.getFullYear(), now.getMonth()];
  if (part.year) {
    return span(
      new Date(Number(part.year), 0, 1),
      new Date(Number(part.year) + 1, 0, 1),
      part.year,
    );
  }
  if (part.isoYear) {
    return dayRange(Number(part.isoYear), Number(part.isoMonth) - 1, Number(part.isoDay));
  }
  if (part.first) {
    const written = fullYear(part.numericYear ?? '');
    const read = readNumericDate(Number(part.first), Number(part.second), written, dayFirst);
    return read && dayRange(written, read.month, read.day);
  }
  if (part.month) return monthRange(Number(part.monthYear), monthIndex(part.month));
  if (part.monthOnly) {
    // Screenshots are from the past, so a month without a year is the latest one that has begun.
    const wanted = monthIndex(part.monthOnly);
    return monthRange(wanted > month ? year - 1 : year, wanted);
  }
  const wanted = monthIndex(part.monthAfter ?? part.monthBefore ?? '');
  const day = Number(part.day ?? part.dayAfter);
  const written = part.yearAfter ?? part.yearLast;
  if (written) return dayRange(Number(written), wanted, day);
  return dayRange(new Date(year, wanted, day) > now ? year - 1 : year, wanted, day);
}

/** Finds the first period of time in what a person typed, such as "last week" or "28 Dec 2026". */
export function findDatePhrase(input: string, now: Date, dayFirst: boolean): DatePhrase | null {
  for (const match of findAll(input, PHRASE)) {
    const part = match.groups ?? {};
    const relative = relativeRange(part, now);
    const range = relative ?? namedRange(part, now, dayFirst);
    if (range) {
      const start = match.index;
      return { start, end: start + match[0].length, range, isRelative: relative !== null };
    }
  }
  return null;
}
