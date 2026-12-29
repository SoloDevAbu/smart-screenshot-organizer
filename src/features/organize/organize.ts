import {
  ScreenshotStatus,
  type Category,
  type Database,
  type Reader,
  type Writer,
} from '@/db/types';
import { detectItems, type DetectedItem } from '@/features/detection/detect';

import { categorize } from './categorize';

/**
 * Raise this when detection or category rules change. Every screenshot is then sorted again from
 * its stored text, without reading any image.
 */
export const RULES_VERSION = 1;

/** Few enough that the screen stays responsive between two batches. */
const BATCH = 10;

interface Unsorted {
  id: number;
  text: string;
  taken_at: number;
}

async function organizeRow(tx: Writer, row: Unsorted): Promise<void> {
  const items = detectItems(row.text, row.taken_at);
  const { category, reason } = categorize(row.text, items);
  // A category that the user chose stays.
  await tx.runAsync(
    `UPDATE screenshots SET rules_version = ?,
       category = CASE category_is_manual WHEN 1 THEN category ELSE ? END,
       category_reason = CASE category_is_manual WHEN 1 THEN NULL ELSE ? END
     WHERE id = ?`,
    [RULES_VERSION, category, reason, row.id],
  );
  await tx.runAsync('DELETE FROM entities WHERE screenshot_id = ?', [row.id]);
  if (items.length === 0) return;
  await tx.runAsync(
    `INSERT INTO entities (screenshot_id, kind, value, label)
     SELECT ?, value ->> 'kind', value ->> 'value', value ->> 'label' FROM json_each(?)
     ORDER BY key`,
    [row.id, JSON.stringify(items)],
  );
}

/**
 * Sorts every screenshot whose text is new, or was last sorted by older rules. Resolves with how
 * many.
 */
export async function organizePending(db: Database): Promise<number> {
  let total = 0;
  let count: number;
  do {
    count = await db.write(async (tx) => {
      const rows = await tx.getAllAsync<Unsorted>(
        `SELECT id, text, taken_at FROM screenshots
         WHERE status = ${ScreenshotStatus.Indexed} AND rules_version < ? LIMIT ?`,
        [RULES_VERSION, BATCH],
      );
      for (const row of rows) await organizeRow(tx, row);
      return rows.length;
    });
    total += count;
  } while (count === BATCH);
  return total;
}

/** Moves screenshots to a category for good. Null returns them to automatic sorting. */
export async function chooseCategories(
  db: Database,
  ids: readonly number[],
  category: Category | null,
): Promise<void> {
  const list = JSON.stringify(ids);
  if (category !== null) {
    await db.write((tx) =>
      tx.runAsync(
        `UPDATE screenshots SET category = ?, category_reason = NULL, category_is_manual = 1
         WHERE id IN (SELECT value FROM json_each(?))`,
        [category, list],
      ),
    );
    return;
  }
  // Those that are automatic already keep their category, so they need no work.
  await db.write((tx) =>
    tx.runAsync(
      `UPDATE screenshots SET category = 'other', category_is_manual = 0, rules_version = 0
       WHERE category_is_manual = 1 AND id IN (SELECT value FROM json_each(?))`,
      [list],
    ),
  );
  await organizePending(db);
}

export const chooseCategory = (db: Database, id: number, category: Category | null) =>
  chooseCategories(db, [id], category);

export interface ScreenshotFacts {
  category: Category;
  /** Why the app chose the category. Null for "other" and for categories the user chose. */
  reason: string | null;
  isManual: boolean;
  items: DetectedItem[];
}

export async function getScreenshotFacts(db: Reader, id: number): Promise<ScreenshotFacts | null> {
  const row = await db.getFirstAsync<{
    category: Category;
    category_reason: string | null;
    category_is_manual: 0 | 1;
  }>('SELECT category, category_reason, category_is_manual FROM screenshots WHERE id = ?', [id]);
  if (!row) return null;
  const items = await db.getAllAsync<DetectedItem>(
    'SELECT kind, value, label FROM entities WHERE screenshot_id = ? ORDER BY id',
    [id],
  );
  return {
    category: row.category,
    reason: row.category_reason,
    isManual: row.category_is_manual === 1,
    items,
  };
}
