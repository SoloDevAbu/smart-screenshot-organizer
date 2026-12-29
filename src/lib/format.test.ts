/** @jest-environment node */
import { formatBytes, formatDay, formatMonth } from './format';

it.each([
  [0, '0 B'],
  [999, '999 B'],
  [1000, '1 KB'],
  [1540, '1.5 KB'],
  [999_600, '1 MB'],
  [248_300_000, '248 MB'],
  [3_200_000_000, '3.2 GB'],
])('writes %d bytes as %s', (bytes, text) => {
  expect(formatBytes(bytes)).toBe(text);
});

it('writes dates in English', () => {
  const time = new Date(2026, 11, 28, 18, 10).getTime();
  expect(formatMonth(time)).toBe('December 2026');
  expect(formatDay(time)).toBe('December 28, 2026');
});
