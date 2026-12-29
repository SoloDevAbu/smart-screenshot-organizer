/** @jest-environment node */
import { migrate } from '@/db/migrations';
import { saveIndexResults } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { chooseCategory, getScreenshotFacts, organizePending } from './organize';

let db: Database;
let close: () => void;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
});
afterEach(() => close());

const TEXT = 'Payment successful\n₹1,250.00\nhelp@example.com';

async function index(id: number, text: string) {
  await db.write((tx) =>
    tx.runAsync('INSERT OR IGNORE INTO screenshots (id, uri, taken_at) VALUES (?, ?, 1)', [
      id,
      `${id}`,
    ]),
  );
  await saveIndexResults(db, [
    { id, stamp: '0@', text, hash: '0'.repeat(16), width: 1, height: 1, error: null },
  ]);
}

it('sorts new text and replaces the results when the text changes', async () => {
  await index(1, TEXT);
  await organizePending(db);
  expect(await getScreenshotFacts(db, 1)).toEqual({
    category: 'payments',
    reason: 'Found "payment successful"',
    isManual: false,
    items: [
      { kind: 'email', value: 'help@example.com', label: 'help@example.com' },
      { kind: 'price', value: 'INR 1250', label: '₹1,250.00' },
    ],
  });

  await index(1, 'nothing special');
  await organizePending(db);
  expect(await getScreenshotFacts(db, 1)).toEqual({
    category: 'other',
    reason: null,
    isManual: false,
    items: [],
  });
});

it('works through more than one batch and leaves unread screenshots alone', async () => {
  for (let id = 1; id <= 25; id += 1) await index(id, TEXT);
  await db.write((tx) => tx.execAsync('UPDATE screenshots SET status = 0 WHERE id = 25'));
  expect(await organizePending(db)).toBe(24);
  expect(await organizePending(db)).toBe(0);
  const rows = await db.getAllAsync<{ category: string; n: number }>(
    'SELECT category, COUNT(*) AS n FROM screenshots GROUP BY category ORDER BY n',
    [],
  );
  expect(rows).toEqual([
    { category: 'other', n: 1 },
    { category: 'payments', n: 24 },
  ]);
});

it('keeps a chosen category until automatic sorting is asked for again', async () => {
  await index(1, TEXT);
  await organizePending(db);
  await chooseCategory(db, 1, 'documents');
  await index(1, `${TEXT} again`);
  await organizePending(db);
  expect(await getScreenshotFacts(db, 1)).toMatchObject({
    category: 'documents',
    reason: null,
    isManual: true,
  });
  await chooseCategory(db, 1, null);
  expect(await getScreenshotFacts(db, 1)).toMatchObject({ category: 'payments', isManual: false });
});

it('finds waiting texts through the index', async () => {
  const [plan] = await db.getAllAsync<{ detail: string }>(
    'EXPLAIN QUERY PLAN SELECT id FROM screenshots WHERE status = 1 AND rules_version < ? LIMIT ?',
    [1, 10],
  );
  expect(plan?.detail).toContain('screenshots_unsorted');
});
