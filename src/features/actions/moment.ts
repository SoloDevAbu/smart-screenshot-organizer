/** A date found in a screenshot, on this phone's clock. */
export interface Moment {
  /** Milliseconds since 1970. For a date without a time, the start of that day. */
  time: number;
  hasTime: boolean;
}

const HOUR = 3_600_000;

/** Reads the value of a detected date: "2026-12-28" or "2026-12-28T15:30". */
export function readMoment(value: string): Moment | null {
  const match = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map((part) => Number(part ?? 0));
  const date = new Date(year!, month! - 1, day, hour, minute);
  return Number.isNaN(date.getTime())
    ? null
    : { time: date.getTime(), hasTime: match[4] !== undefined };
}

/** Start and end for a new event. Android wants whole days in UTC, iOS on the phone's clock. */
export function eventTimes({ time, hasTime }: Moment, os: string): { start: number; end: number } {
  if (hasTime) return { start: time, end: time + HOUR };
  if (os !== 'android') return { start: time, end: time };
  const date = new Date(time);
  const day = (offset: number) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() + offset);
  return { start: day(0), end: day(1) };
}
