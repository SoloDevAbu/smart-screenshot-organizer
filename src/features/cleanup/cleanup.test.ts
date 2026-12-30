/** @jest-environment node */
import { digestFile } from '@engine';
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { refreshLibrary, useLibrary } from '@/features/library/library-store';
import { deleteScreenshots } from '@/features/library/originals';
import { openTestDatabase } from '@/test/node-database';

import { getSuggestions, getUsage } from './insights';
import {
  deleteSelected,
  emptiedGroups,
  forgetKept,
  keep,
  LibraryChangedError,
  LibraryUncheckedError,
  loadReview,
  REVIEW_LIMIT,
} from './review';
import { candidates } from './sections';

jest.mock('@/features/library/library-store', () => {
  const state = { access: 'all', hasFailed: false };
  return { refreshLibrary: jest.fn(), useLibrary: { getState: jest.fn(() => state) } };
});
jest.mock('@/features/library/originals', () => ({ deleteScreenshots: jest.fn(async () => true) }));

const NOW = new Date(2026, 11, 28, 12).getTime();
const DAY = 24 * 60 * 60 * 1000;
const HASH = '8040c0a0f0e08c12';
const NOTE = 'Shopping list for the weekend with milk bread and apples';

let db: Database;
let close: () => void;
let version = 0;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
  jest.clearAllMocks();
  version += 1; // Digests are remembered by id and version.
});
afterEach(() => close());

interface Row {
  id: number;
  file?: string;
  days?: number;
  bytes?: number;
  text?: string;
  phash?: string;
  category?: string;
  width?: number;
  height?: number;
  status?: number;
  is_available?: number;
}

async function add(...rows: Row[]) {
  await db.write(async (tx) => {
    for (const row of rows) {
      await tx.runAsync(
        `INSERT INTO screenshots (id, asset_id, uri, taken_at, modified_at, width, height, byte_size,
           phash, text, category, status, is_available) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.id,
          String(row.id),
          row.file ?? `file-${row.id}`,
          NOW - (row.days ?? 2) * DAY,
          version,
          row.width ?? 720,
          row.height ?? 1560,
          row.bytes ?? 1000 + row.id,
          row.phash ?? '0000000000000000',
          row.text ?? '',
          row.category ?? 'other',
          row.status ?? 1,
          row.is_available ?? 1,
        ],
      );
    }
  });
}

const run = (sql: string) => db.write((tx) => tx.execAsync(sql));
const idsOf = async (section: Parameters<typeof loadReview>[1]) =>
  (await loadReview(db, section, NOW)).groups.map((group) => group.items.map((item) => item.id));

// The mocked digest of a file is its address.
const copy = (id: number, file = 'same') => ({ id, file, bytes: 500, phash: HASH });

describe('copies', () => {
  it('proves copies by their content and selects all but the original', async () => {
    await add(
      { ...copy(1), days: 3 },
      { ...copy(2), days: 9 },
      { ...copy(3), days: 1 },
      copy(4, 'different file of the same size'),
      { id: 5, file: 'same', bytes: 501, phash: HASH },
    );
    const review = await loadReview(db, 'copies', NOW);
    expect(review.groups.map((group) => group.items.map((item) => item.id))).toEqual([[2, 1, 3]]);
    expect([...review.preselected]).toEqual([1, 3]);
    // The one with another size cannot be a copy, so it is not read.
    expect(digestFile).toHaveBeenCalledTimes(4);
  });

  it('never selects something that is in use, and keeps it instead of the original', async () => {
    await add({ ...copy(1), days: 9 }, copy(2), copy(3), copy(4), copy(5), copy(6), copy(7));
    await run(`UPDATE screenshots SET is_favorite = 1 WHERE id = 2;
      INSERT INTO tags (id, name) VALUES (1, 'a'); INSERT INTO screenshot_tags VALUES (3, 1);
      INSERT INTO collections (id, name, created_at) VALUES (1, 'c', 0);
      INSERT INTO collection_items VALUES (1, 4, 0);
      INSERT INTO reminders (screenshot_id, fire_at, is_done) VALUES (5, 0, 0), (6, 0, 1);
      UPDATE screenshots SET category_is_manual = 1 WHERE id = 7;`);
    const review = await loadReview(db, 'copies', NOW);
    expect([...review.preselected].sort()).toEqual([1, 6]);
  });

  it('keeps the one in the photo library instead of one shared in from another app', async () => {
    await add({ ...copy(1), days: 9 }, { ...copy(2), days: 1 });
    await run('UPDATE screenshots SET asset_id = NULL WHERE id = 1');
    const review = await loadReview(db, 'copies', NOW);
    expect([...review.preselected]).toEqual([1]);
  });

  it('leaves out files that cannot be read, are unread or are not available', async () => {
    jest.mocked(digestFile).mockRejectedValueOnce(new Error('Only in iCloud'));
    await add(copy(1), copy(2), { ...copy(3), status: 0 }, { ...copy(4), is_available: 0 });
    expect(await idsOf('copies')).toEqual([]);
    // The failed file is tried again after a while, although nothing in the library changed.
    jest.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 61_000);
    expect(await idsOf('copies')).toEqual([[1, 2]]);
  });

  it('limits one review, and always leaves one of a very large set', async () => {
    await add(...Array.from({ length: REVIEW_LIMIT + 20 }, (_, index) => copy(index + 1)));
    const review = await loadReview(db, 'copies', NOW);
    expect(review.groups[0]?.items).toHaveLength(REVIEW_LIMIT);
    expect(review.preselected.size).toBe(REVIEW_LIMIT - 1);
    expect(review.total).toBe(REVIEW_LIMIT + 20);
  });
});

describe('similar', () => {
  const look = (id: number, more: Partial<Row> = {}) => ({ id, phash: HASH, text: NOTE, ...more });

  it('groups them without selecting any, the sharpest first', async () => {
    await add(look(1, { width: 360, height: 780 }), look(2), look(3, { text: `${NOTE} 42` }));
    const review = await loadReview(db, 'similar', NOW);
    expect(review.groups.map((group) => group.items.map((item) => item.id))).toEqual([[2, 1]]);
    expect(review.preselected.size).toBe(0);
  });

  it('shows a set of exact copies only once', async () => {
    await add({ ...look(1), ...copy(1) }, { ...look(2), ...copy(2) });
    expect(await idsOf('similar')).toEqual([]);
    await add({ ...look(3), ...copy(3) }, look(4));
    expect(await idsOf('copies')).toEqual([[1, 2, 3]]);
    expect(await idsOf('similar')).toEqual([[1, 4]]);
  });

  it('works across pages of rows', async () => {
    const others = Array.from({ length: 450 }, (_, i) =>
      look(i + 2, { text: `${NOTE} number ${i}x` }),
    );
    await add(look(1), ...others, look(900));
    expect(await idsOf('similar')).toEqual([[1, 900]]);
  });

  it('notices changes, and does not look again without any', async () => {
    await add(look(1), look(2));
    const read = jest.spyOn(db, 'getAllAsync');
    await idsOf('similar');
    const first = read.mock.calls.length;
    await idsOf('similar');
    expect(read.mock.calls.length - first).toBe(1);
    await run('DELETE FROM screenshots WHERE id = 2');
    expect(await idsOf('similar')).toEqual([]);
  });
});

describe('other suggestions', () => {
  it('finds old login codes, but no codes that stay valid', async () => {
    await add(
      { id: 1, text: 'Your verification code is 482913' },
      { id: 2, text: 'Your OTP is 4829', days: 0.5 },
      { id: 3, text: 'Recovery codes. Use one instead of a verification code: 4829 1123' },
      { id: 4, text: `Verification code 1234 ${'long article '.repeat(60)}` },
      { id: 5, text: 'Enter the verification code' },
      { id: 6, text: 'Back-up codes, if you cannot get a verification code: 4829 1123' },
    );
    expect(await idsOf('codes')).toEqual([[1]]);
  });

  it('finds trips whose last date has passed', async () => {
    await add(...[1, 2, 3].map((id) => ({ id, category: 'travel', days: 30 })), {
      id: 4,
      category: 'payments',
      days: 30,
    });
    await run(`INSERT INTO entities (screenshot_id, kind, value, label) VALUES
      (1, 'date', '2026-12-01T10:30', ''), (1, 'date', '2026-12-05', ''), (1, 'url', 'https://a', ''),
      (2, 'date', '2026-12-01', ''), (2, 'date', '2027-01-15', ''), (4, 'date', '2026-12-01', ''), (3, 'date', '2026-08-15', '')`);
    expect(await idsOf('trips')).toEqual([[1]]);
    // Not the index of all dates: with 10,000 screenshots, that made this screen take seconds.
    const { where, params } = candidates('trips', NOW);
    const plan = await db.getAllAsync<{ detail: string }>(
      `EXPLAIN QUERY PLAN SELECT count(*) FROM screenshots s WHERE ${where}`,
      params,
    );
    const steps = plan.map((step) => step.detail).filter((step) => step.startsWith('SEARCH e '));
    expect(steps).toEqual(['SEARCH e USING INDEX entities_screenshot (screenshot_id=?)']);
  });

  it('finds old and large ones, but nothing in use, and selects nothing', async () => {
    await add(
      { id: 1, days: 400 },
      { id: 2, days: 500 },
      { id: 3, days: 600 },
      { id: 4, days: 300, bytes: 6_000_000 },
      { id: 5, days: 300, bytes: 9_000_000 },
    );
    await run('UPDATE screenshots SET is_favorite = 1 WHERE id = 3');
    expect(await idsOf('old')).toEqual([[2, 1]]);
    expect(await idsOf('large')).toEqual([[5, 4]]);
    expect((await loadReview(db, 'old', NOW)).preselected.size).toBe(0);
  });

  it('does not suggest again what was kept, until asked', async () => {
    await add({ id: 1, days: 400, bytes: 6_000_000 }, copy(2), copy(3));
    await keep(db, 'old', [1, 99]);
    expect(await idsOf('old')).toEqual([]);
    expect(await idsOf('large')).toEqual([[1]]);
    await keep(db, 'copies', [2, 3]);
    expect(await idsOf('copies')).toEqual([]);
    // A new copy brings the set back.
    await add(copy(4));
    expect(await idsOf('copies')).toEqual([[2, 3, 4]]);
    expect([...(await loadReview(db, 'copies', NOW)).preselected]).toEqual([4]);
    expect((await getSuggestions(db, NOW)).kept).toBe(3);
    await forgetKept(db);
    expect(await idsOf('old')).toEqual([[1]]);
  });
});

describe('deleting', () => {
  it('passes on exactly what was selected', async () => {
    await add(copy(1), copy(2), copy(3));
    const review = await loadReview(db, 'copies', NOW);
    expect(await deleteSelected(db, review, review.preselected)).toBe(true);
    expect(refreshLibrary).toHaveBeenCalled();
    const [, rows] = jest.mocked(deleteScreenshots).mock.calls[0] ?? [];
    expect(rows?.map((row) => row.id)).toEqual([2, 3]);
  });

  it.each([
    ['was deleted elsewhere', 'DELETE FROM screenshots WHERE id = 1'],
    ['was edited', 'UPDATE screenshots SET modified_at = 99999 WHERE id = 1'],
    ['cannot be seen any more', 'UPDATE screenshots SET is_available = 0 WHERE id = 1'],
  ])('deletes nothing when the copy to keep %s', async (_, change) => {
    await add(copy(1), copy(2));
    const review = await loadReview(db, 'copies', NOW);
    await run(change);
    await expect(deleteSelected(db, review, review.preselected)).rejects.toThrow(
      LibraryChangedError,
    );
    expect(deleteScreenshots).not.toHaveBeenCalled();
  });

  it('deletes nothing when the library could not be checked', async () => {
    await add({ id: 1, days: 400 });
    const review = await loadReview(db, 'old', NOW);
    jest
      .mocked(useLibrary.getState)
      .mockReturnValueOnce({ access: 'all', hasFailed: true } as never);
    await expect(deleteSelected(db, review, new Set([1]))).rejects.toThrow(LibraryUncheckedError);
  });

  it('knows when no copy would be left', async () => {
    await add(copy(1), copy(2));
    const review = await loadReview(db, 'copies', NOW);
    expect(emptiedGroups(review, review.preselected)).toHaveLength(0);
    expect(emptiedGroups(review, new Set([1, 2]))).toHaveLength(1);
  });
});

describe('insights', () => {
  it('adds up space by category and month', async () => {
    await add(
      { id: 1, bytes: 100, category: 'travel', days: 2 },
      { id: 2, bytes: 200, category: 'travel', days: 40 },
      { id: 3, bytes: 50, days: 2000 },
      { id: 4, bytes: 0, status: 0 },
      { id: 5, bytes: 999, is_available: 0 },
    );
    const usage = await getUsage(db, NOW);
    expect(usage).toMatchObject({ count: 4, bytes: 350, unmeasured: 1 });
    expect(usage.categories.map((row) => [row.category, row.bytes])).toEqual([
      ['travel', 300],
      ['other', 50],
    ]);
    expect(usage.months).toHaveLength(12);
    expect(usage.months.slice(-2).map((month) => [month.count, month.bytes])).toEqual([
      [1, 200],
      [2, 100],
    ]);
  });

  it('counts a screenshot with two reasons once', async () => {
    await add({ id: 1, days: 400, bytes: 6_000_000 }, copy(2), copy(3));
    const { sections, total } = await getSuggestions(db, NOW);
    expect(sections.map((row) => [row.section, row.count])).toEqual([
      ['copies', 1],
      ['old', 1],
      ['large', 1],
    ]);
    expect(total).toEqual({ count: 2, bytes: 6_000_500 });
  });

  it('works with an empty library', async () => {
    expect(await getUsage(db, NOW)).toMatchObject({ count: 0, bytes: 0, categories: [] });
    expect((await getSuggestions(db, NOW)).total).toEqual({ count: 0, bytes: 0 });
  });
});
