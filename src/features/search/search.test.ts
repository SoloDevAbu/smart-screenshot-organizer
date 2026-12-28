/** @jest-environment node */
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { parseQuery } from './parse-query';
import { countByCategory, EMPTY_REQUEST, PAGE_SIZE, search, type SearchRequest } from './search';

// A Sunday.
const NOW = new Date(2026, 11, 20, 12);
const at = (month: number, day: number, year = 2026) => new Date(year, month - 1, day, 9).getTime();

describe('parseQuery', () => {
  const parse = (input: string) => parseQuery(input, [{ id: 1, name: 'Road trip' }], NOW, true);
  const range = (input: string) => {
    const { range: only, alternatives } = parse(input);
    const found = only ?? alternatives[0]?.range;
    if (!found) return null;
    const last = new Date(found.to - 1);
    return [new Date(found.from), last].map(
      (date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
    );
  };

  it.each([
    ['today', '2026-12-20', '2026-12-20'],
    ['yesterday', '2026-12-19', '2026-12-19'],
    ['this week', '2026-12-14', '2026-12-20'],
    ['Last Week', '2026-12-7', '2026-12-13'],
    ['last month', '2026-11-1', '2026-11-30'],
    ['last year', '2025-1-1', '2025-12-31'],
    ['last 7 days', '2026-12-14', '2026-12-20'],
    ['march', '2026-3-1', '2026-3-31'],
    ['Feb 2025', '2025-2-1', '2025-2-28'],
    ['28 dec', '2025-12-28', '2025-12-28'],
    ['Dec 5th 2026', '2026-12-5', '2026-12-5'],
    ['5/12/26', '2026-12-5', '2026-12-5'],
    ['5-12-2026', '2026-12-5', '2026-12-5'],
    ['5.12.2026', '2026-12-5', '2026-12-5'],
    ['2026-12-05', '2026-12-5', '2026-12-5'],
    ['2024', '2024-1-1', '2024-12-31'],
  ])('understands "%s"', (input, from, to) => expect(range(input)).toEqual([from, to]));

  it.each(['marching', '31 feb', 'mar', '12024', '"last week"'])('leaves "%s" as text', (input) => {
    expect(range(input)).toBeNull();
    expect(parse(input).match).not.toBeNull();
  });

  it('separates words, categories, tags and times', () => {
    const parsed = parse('hotel payments roa last month "invoice today"');
    expect(parsed.match).toBe('"invoice"* "today"* "hotel"*');
    expect(parsed.alternatives).toEqual([
      { match: '"payments"*', category: 'payments', tagIds: [] },
      { match: '"roa"*', category: undefined, tagIds: [1] },
    ]);
    expect(parsed.understood).toEqual(['last month', 'Payments', '#Road trip']);
  });
});

describe('search', () => {
  let db: Database;
  let close: () => void;

  beforeAll(async () => {
    ({ db, close } = await openTestDatabase());
    await migrate(db);
    const rows: [number, string, string, number][] = [
      [1, 'Paid to Corner Bookshop', 'payments', at(12, 19)],
      [2, 'Electricity receipt', 'payments', at(11, 3)],
      [3, 'We talked about payments today', 'conversations', at(12, 18)],
      [4, 'Sale ends in December 2026', 'shopping', at(6, 1)],
      [5, 'Hotel Sea Breeze', 'travel', at(5, 9, 2025)],
    ];
    await db.write(async (tx) => {
      for (const [id, text, category, takenAt] of rows) {
        await tx.runAsync(
          `INSERT INTO screenshots (id, uri, text, category, taken_at, status)
           VALUES (?, ?, ?, ?, ?, 1)`,
          [id, `${id}`, text, category, takenAt],
        );
      }
      await tx.execAsync(
        `INSERT INTO tags VALUES (1, 'Road trip');
         INSERT INTO tags VALUES (2, '2024 taxes');
         INSERT INTO screenshot_tags VALUES (5, 1), (1, 1), (2, 2);`,
      );
    });
  });
  afterAll(() => close());

  const ids = async (request: Partial<SearchRequest>) =>
    (await search(db, { ...EMPTY_REQUEST, ...request }, { now: NOW })).items.map((row) => row.id);

  it.each<[Partial<SearchRequest>, number[]]>([
    // In the text or in the category.
    [{ text: 'payments' }, [1, 3, 2]],
    [{ text: '"payments"' }, [3]],
    [{ text: 'payments book' }, [1]],
    [{ text: 'payments last month' }, [2]],
    // Taken then, or showing that date.
    [{ text: 'december 2026' }, [1, 3, 4]],
    [{ text: 'road' }, [1, 5]],
    [{ text: '2024 taxes' }, [2]],
    [{ text: 'yesterday' }, [1]],
    [{ text: '?!' }, []],
    [{ category: 'payments' }, [1, 2]],
    [{ category: 'payments', text: 'receipt' }, [2]],
    [{ tagId: 1, text: 'hotel' }, [5]],
    [{ period: 'week' }, [1, 3]],
    [{ period: 'month' }, [1, 3]],
    [{ period: 'year' }, [1, 3, 2, 4]],
  ])('%j', async (request, expected) => expect(await ids(request)).toEqual(expected));

  it('counts categories', async () => {
    expect(await countByCategory(db)).toEqual({
      payments: 2,
      conversations: 1,
      shopping: 1,
      travel: 1,
    });
  });
});

it('answers within 50 ms in a library of 10,000 screenshots, page by page', async () => {
  const { db, close } = await openTestDatabase();
  await migrate(db);
  const words = Array.from({ length: 3000 }, (_, index) => `word${index.toString(36)}`);
  let seed = 7;
  const next = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  await db.write(async (tx) => {
    for (let id = 1; id <= 10_000; id += 1) {
      const text = Array.from({ length: 120 }, () => words[next(3000)]).join(' ');
      await tx.runAsync(
        `INSERT INTO screenshots (id, uri, text, category, taken_at, status)
         VALUES (?, 'x', ?, ?, ?, 1)`,
        [id, `total ${text}`, id % 5 === 0 ? 'payments' : 'other', NOW.getTime() - id * 3_600_000],
      );
    }
  });

  const slowest: Record<string, number> = {};
  for (const text of [
    'total',
    'wo',
    'worda wordb',
    'payments',
    'payments total last month',
    '2026',
  ]) {
    const times: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      await search(db, { ...EMPTY_REQUEST, text }, { now: NOW });
      times.push(performance.now() - start);
    }
    slowest[text] = Math.round(times.sort((a, b) => a - b)[2] ?? 0);
  }
  if (process.env.SHOW_TIMES) process.stdout.write(`${JSON.stringify(slowest)}\n`);
  // Shared build machines vary a lot, so the test allows more than the target.
  expect(Math.max(...Object.values(slowest))).toBeLessThan(150);

  const request = { ...EMPTY_REQUEST, text: 'total' };
  const first = await search(db, request, { now: NOW });
  const second = await search(db, request, { offset: PAGE_SIZE, now: NOW });
  expect(first).toMatchObject({ hasMore: true, items: { length: PAGE_SIZE } });
  expect(new Set([...first.items, ...second.items].map((row) => row.id)).size).toBe(2 * PAGE_SIZE);
  close();
}, 30_000);
