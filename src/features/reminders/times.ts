import type { Moment } from '@/features/actions/moment';

export interface Suggestion {
  label: string;
  time: number;
}

const HOUR = 3_600_000;
const MORNING = 9;
const EVENING = 18;

/** An hour on the day `days` after the one of `time`. Also right when the clocks change. */
function onDay(time: number, days: number, hour: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, hour).getTime();
}

/** Times to choose from, all of them in the future. Those for the event come first. */
export function suggestTimes(now: number, event: Moment | null): Suggestion[] {
  const forEvent = !event
    ? []
    : event.hasTime
      ? [
          { label: '1 hour before', time: event.time - HOUR },
          { label: 'At that time', time: event.time },
          { label: '1 day before', time: dayBefore(event.time) },
        ]
      : [
          { label: 'That morning', time: onDay(event.time, 0, MORNING) },
          { label: 'The day before', time: onDay(event.time, -1, MORNING) },
        ];
  const general = [
    { label: 'In 1 hour', time: Math.ceil((now + HOUR) / 60_000) * 60_000 },
    { label: 'This evening', time: onDay(now, 0, EVENING) },
    { label: 'Tomorrow morning', time: onDay(now, 1, MORNING) },
    { label: 'Next week', time: onDay(now, 7, MORNING) },
  ];
  return [...forEvent, ...general].filter(({ time }) => time > now);
}

function dayBefore(time: number): number {
  const date = new Date(time);
  date.setDate(date.getDate() - 1);
  return date.getTime();
}
