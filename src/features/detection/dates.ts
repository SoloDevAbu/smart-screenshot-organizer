import type { Found } from './links';
import { findAll } from './text';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH_PATTERN =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/** 0 for January. The name may be short or full. */
export const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

const pad = (value: number) => String(value).padStart(2, '0');

export function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(year, month, day);
  return year >= 1900 && year < 2100 && date.getMonth() === month && date.getDate() === day;
}

/**
 * Whether this phone writes 1 February as 1/2 (most countries) or 2/1 (United States). Compares two
 * days of one month, because not every language writes digits the same way.
 */
export function readsDayFirst(): boolean {
  const [second, twelfth] = [2, 12].map(
    (day) =>
      new Date(2001, 10, day)
        .toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' })
        .match(/\p{Nd}+/u)?.[0],
  );
  return second !== twelfth;
}

/** Reads 3/4/2026 the way the phone writes dates, unless only the other way is possible. */
export function readNumericDate(
  first: number,
  second: number,
  year: number,
  dayFirst: boolean,
): { month: number; day: number } | null {
  const orders = dayFirst ? [true, false] : [false, true];
  for (const isDayFirst of orders) {
    const [day, month] = isDayFirst ? [first, second - 1] : [second, first - 1];
    if (isRealDate(year, month, day)) return { month, day };
  }
  return null;
}

export const fullYear = (year: string) => (year.length === 2 ? 2000 + Number(year) : Number(year));

/** The year that puts the date closest to when the screenshot was taken. */
function guessYear(month: number, day: number, takenAt: number): number {
  const taken = new Date(takenAt).getFullYear();
  const distance = (year: number) =>
    isRealDate(year, month, day)
      ? Math.abs(new Date(year, month, day).getTime() - takenAt)
      : Number.POSITIVE_INFINITY;
  return [taken, taken + 1, taken - 1].reduce((a, b) => (distance(b) < distance(a) ? b : a));
}

const WEEKDAY =
  '(?:(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\\.?,? +)?';
const day = (name: string) => `(?<${name}>\\d{1,2})(?:st|nd|rd|th)?`;
const DATE = new RegExp(
  `(?<![\\w./:,$\\uFFFC-])${WEEKDAY}(?:` +
    [
      '(?<isoYear>\\d{4})(?<dash>[-/])(?<isoMonth>\\d{1,2})\\k<dash>(?<isoDay>\\d{1,2})',
      '(?<first>\\d{1,2})(?<slash>[-/])(?<second>\\d{1,2})\\k<slash>(?<year>\\d{4}|\\d{2})',
      '(?<dotFirst>\\d{1,2})\\.(?<dotSecond>\\d{1,2})\\.(?<dotYear>\\d{4})',
      // 28 Dec, 28th December 2026, 28 Dec '26 and, in messages from banks, 28Dec26.
      `${day('dayBefore')}(?: of)?[ -]?(?<monthAfter>${MONTH_PATTERN})(?:(?<gluedYear>\\d{2})\\b|\\b\\.?` +
        "(?:,?[ -]*(?<yearAfter>(?:19|20)\\d{2})\\b|[ -]?['\\u2019-](?<shortYear>\\d{2})\\b)?)",
      `(?<monthBefore>${MONTH_PATTERN})\\.? ?${day('dayAfter')}\\b(?:,? *(?<yearLast>(?:19|20)\\d{2})\\b)?`,
      '(?<tomorrow>tomorrow)\\b',
    ].join('|') +
    // Not in the middle of a longer number, and never without a year that follows.
    ')(?![\\d/%]|[.:-]\\d|,\\d(?!\\d?(?::\\d{2}| ?[ap]\\.?m))|,?[ -]*(?:19|20)\\d{2}\\b)',
  'gi',
);

// A time needs a colon or "am"/"pm", so that prices and counts are not read as one.
const TIME =
  '(?:(?<hour>\\d{1,2}):(?<minute>\\d{2})(?::\\d{2})?(?: ?(?<half>[ap])\\.?m\\b)?' +
  '|(?<wholeHour>\\d{1,2})(?:\\.(?<dotMinute>\\d{2}))? ?(?<wholeHalf>[ap])\\.?m\\b)';
const TIME_AFTER = new RegExp(
  `^(?:T|,? *(?<joined>(?:at|by|from)\\b|[|\\u00b7\\u2022@-])? *)${TIME}(?![\\d:])`,
  'i',
);
const TIME_BEFORE = new RegExp(`(?<![\\d.:])${TIME},? *(?:on\\b|[|\\u00b7\\u2022-])? *$`, 'i');

/** "15:30" from the groups of `TIME`, or null when it is not a time of day. */
function readTime(match: RegExpExecArray | null): string | null {
  if (!match) return null;
  let hour = Number(match.groups?.hour ?? match.groups?.wholeHour);
  const minute = Number(match.groups?.minute ?? match.groups?.dotMinute ?? 0);
  const half = (match.groups?.half ?? match.groups?.wholeHalf)?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === 'p' ? 12 : 0);
  }
  return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null;
}

function readDate(match: RegExpExecArray, takenAt: number, dayFirst: boolean): string | null {
  const part = match.groups ?? {};
  let year: number;
  let month: number;
  let day: number;
  if (part.isoYear) {
    [year, month, day] = [Number(part.isoYear), Number(part.isoMonth) - 1, Number(part.isoDay)];
  } else if (part.first || part.dotFirst) {
    year = fullYear(part.year ?? part.dotYear ?? '');
    const first = Number(part.first ?? part.dotFirst);
    const read = readNumericDate(first, Number(part.second ?? part.dotSecond), year, dayFirst);
    if (!read) return null;
    ({ month, day } = read);
  } else if (part.tomorrow) {
    const taken = new Date(takenAt);
    const next = new Date(taken.getFullYear(), taken.getMonth(), taken.getDate() + 1);
    [year, month, day] = [next.getFullYear(), next.getMonth(), next.getDate()];
  } else {
    const name = part.monthAfter ?? part.monthBefore ?? '';
    // "you may 2 times": the month is always written "May" or "MAY".
    if (name === 'may') return null;
    month = monthIndex(name);
    day = Number(part.dayBefore ?? part.dayAfter);
    const written = part.gluedYear ?? part.yearAfter ?? part.shortYear ?? part.yearLast;
    year = written ? fullYear(written) : guessYear(month, day, takenAt);
  }
  return isRealDate(year, month, day) ? `${year}-${pad(month + 1)}-${pad(day)}` : null;
}

/** Values are local times without a zone: "2026-12-28" or "2026-12-28T15:30". */
export function findDates(text: string, takenAt: number, dayFirst: boolean): Found[] {
  const found: Found[] = [];
  let done = 0;
  for (const match of findAll(text, DATE)) {
    const date = readDate(match, takenAt, dayFirst);
    if (!date) continue;
    let start = match.index;
    let end = start + match[0].length;
    let time: string | null = null;
    const after = TIME_AFTER.exec(text.slice(end, end + 24));
    time = readTime(after);
    if (match.groups?.tomorrow) {
      // Alone it is mostly just talk, and a time after it is often when the message was sent.
      if (!after?.groups?.joined || !time) continue;
    }
    if (after && time) {
      end += after[0].length;
    } else {
      const from = Math.max(done, start - 24);
      const earlier = TIME_BEFORE.exec(text.slice(from, start));
      time = readTime(earlier);
      if (earlier && time) start = from + earlier.index;
    }
    done = end;
    found.push({ start, end, value: time ? `${date}T${time}` : date });
  }
  return found;
}
