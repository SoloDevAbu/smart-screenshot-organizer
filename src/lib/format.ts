// The app is in English only, so dates are too.
const MONTH = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });
const SHORT_MONTH = new Intl.DateTimeFormat('en', { month: 'short' });
const DAY = new Intl.DateTimeFormat('en', { dateStyle: 'long' });
const DAY_AND_TIME = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

export const formatMonth = (time: number) => MONTH.format(time);
export const formatShortMonth = (time: number) => SHORT_MONTH.format(time);
export const formatDay = (time: number) => DAY.format(time);
export const formatDateTime = (time: number) => DAY_AND_TIME.format(time);

/** Decimal units, like the settings of both phone systems. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1000;
    unit += 1;
  } while (value >= 999.5 && unit < units.length - 1);
  return `${value < 10 ? value.toFixed(1).replace(/\.0$/, '') : Math.round(value)} ${units[unit]}`;
}
