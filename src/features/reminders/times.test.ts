import { combine } from './time-picker';
import { suggestTimes } from './times';

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime();
const labels = (...args: Parameters<typeof suggestTimes>) =>
  suggestTimes(...args).map(({ label }) => label);

it('suggests only times that are still to come', () => {
  expect(labels(at(28, 12), null)).toEqual([
    'In 1 hour',
    'This evening',
    'Tomorrow morning',
    'Next week',
  ]);
  expect(labels(at(28, 20), null)).toEqual(['In 1 hour', 'Tomorrow morning', 'Next week']);
});

it('starts with times that fit the date in the screenshot', () => {
  const flight = suggestTimes(at(28, 12), { time: at(30, 15, 30), hasTime: true });
  expect(flight.slice(0, 3)).toEqual([
    { label: '1 hour before', time: at(30, 14, 30) },
    { label: 'At that time', time: at(30, 15, 30) },
    { label: '1 day before', time: at(29, 15, 30) },
  ]);
  expect(labels(at(28, 12), { time: at(28, 12, 30), hasTime: true })[0]).toBe('At that time');
  expect(suggestTimes(at(28, 12), { time: at(30, 0), hasTime: false }).slice(0, 2)).toEqual([
    { label: 'That morning', time: at(30, 9) },
    { label: 'The day before', time: at(29, 9) },
  ]);
});

it('changes the day without the time, and the time without the day', () => {
  expect(combine(at(28, 9, 15), at(30, 23, 59), 'date')).toBe(at(30, 9, 15));
  expect(combine(at(28, 9, 15), at(30, 18, 40), 'time')).toBe(at(28, 18, 40));
});
