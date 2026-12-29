/** @jest-environment node */
import hashes from '@/test/screen-hashes.json';
import { HELD_OUT, TUNING } from '@/test/samples';

import { areSimilar, signatureOf, type Signature } from './signature';

/**
 * Hashes of the invented screenshots in `samples.ts`, drawn as app screens in a browser: as they
 * are, a quarter of an hour later, scrolled a little, as a JPEG of half the size, and with other
 * numbers. The texts are the real ones, not what text recognition would make of them.
 */
const screens = [...TUNING, ...HELD_OUT].map((sample, index) => {
  const [base, later, scrolled, small, renumbered] = hashes[index] as [
    string,
    string,
    string,
    string,
    string,
  ];
  return { text: sample.text, base, later, scrolled, small, renumbered };
});

const sign = (phash: string, text: string, width = 720, height = 1560) =>
  signatureOf({ phash, text, width, height });
const match = (a: Signature | null, b: Signature | null) =>
  a !== null && b !== null && a.keys.some((key) => b.keys.includes(key)) && areSimilar(a, b);
const count = (test: (screen: (typeof screens)[number]) => boolean) => screens.filter(test).length;

it('finds the same screen again later, and as a smaller copy', () => {
  const again = count(({ text, base, later }) =>
    match(sign(base, `10:32 84%\n${text}`), sign(later, `10:47 79%\n${text}`)),
  );
  const small = count(({ text, base, small: copy }) =>
    match(sign(base, text), sign(copy, text, 360, 780)),
  );
  const scrolled = count(({ text, base, scrolled: moved }) =>
    match(sign(base, text), sign(moved, text)),
  );
  expect([again, small]).toEqual([screens.length, screens.length]);
  expect(scrolled).toBeGreaterThanOrEqual(screens.length - 4);
});

it('never takes two different screens for the same', () => {
  const signatures = screens.map(({ base, text }) => sign(base, text));
  const wrong = signatures.flatMap((a, i) => signatures.slice(i + 1).filter((b) => match(a, b)));
  expect(wrong).toHaveLength(0);
});

it('treats the same receipt with another number as different', () => {
  const wrong = screens.filter(
    ({ text, base, renumbered }) =>
      /\d{3}/.test(text) &&
      match(
        sign(base, text),
        sign(
          renumbered,
          text.replace(/\d(?=\d\d)/, (digit) => String((Number(digit) + 3) % 10)),
        ),
      ),
  );
  expect(wrong).toHaveLength(0);
});

const HASH = '8040c0a0f0e08c12';
it('keeps an amount in the first lines, but not the clock', () => {
  const text = 'Paid to Corner Bookshop with your saved card';
  expect(match(sign(HASH, `10:32\n₹50\n${text}`), sign(HASH, `10:33\n₹50\n${text}`))).toBe(true);
  expect(match(sign(HASH, `10:32\n₹50\n${text}`), sign(HASH, `10:32\n₹70\n${text}`))).toBe(false);
});

it('does not take a bare number for the battery level', () => {
  const text = 'Paid to Corner Bookshop with your saved card';
  const receipt = (amount: string) => sign(HASH, `10:32\n${amount}\n${text}`);
  expect(match(receipt('50'), receipt('70'))).toBe(false);
  expect(match(receipt('50.00'), receipt('70.00'))).toBe(false);
  expect(match(receipt('5G 50%'), receipt('LTE 70%'))).toBe(true);
});

it('tells a refund from a charge, and dollars from euros', () => {
  const entry = (amount: string) => sign(HASH, `Corner Bookshop card payment ${amount} was booked`);
  expect(match(entry('+$500'), entry('-$500'))).toBe(false);
  expect(match(entry('$500'), entry('€500'))).toBe(false);
  expect(match(entry('$ 500'), entry('$500'))).toBe(true);
});

it('ignores how long ago something was', () => {
  const text = 'The quick brown fox jumps over the lazy dog';
  expect(match(sign(HASH, `${text} 5 min ago`), sign(HASH, `${text} 12 min ago`))).toBe(true);
});

it('compares pictures without text by the picture only, and strictly', () => {
  expect(match(sign(HASH, ''), sign('8040c0a0f0e08c10', ''))).toBe(true);
  expect(match(sign(HASH, ''), sign('8040c0a0f0e083ed', ''))).toBe(false);
  expect(match(sign(HASH, ''), sign(HASH, '', 1560, 720))).toBe(false);
});

it('leaves out plain images, because their hashes are all alike', () => {
  expect(sign('0000000000000000', '')).toBeNull();
  expect(sign('0000000000000001', 'Hello')).toBeNull();
});

it('is quick on the kind of text that is slow for careless patterns', () => {
  const start = performance.now();
  sign(HASH, `${'1 '.repeat(20_000)}x\n${'% '.repeat(20_000)}y`);
  expect(performance.now() - start).toBeLessThan(1000);
});
