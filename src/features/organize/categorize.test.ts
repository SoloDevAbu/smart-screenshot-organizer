/** @jest-environment node */
import { categorize } from './categorize';

it.each(['Alarm\n06:30\n07:15\n08:00', 'Main Street 10:05\nMarket 10:12\nHarbour 10:20', ''])(
  'does not guess without a clear word: %j',
  (text) => expect(categorize(text, [])).toEqual({ category: 'other', reason: null }),
);

it('explains its choice with the words it found', () => {
  expect(categorize('Boarding pass\nGate 14 Seat 12A', [])).toEqual({
    category: 'travel',
    reason: 'Found "boarding pass", "gate 14", "seat 12a"',
  });
});
