import type { IndexResult } from '@engine';

import { ScreenshotStatus, type Database, type ScreenshotRow } from './types';

/** Columns lists need. Leaves out `text`, which can be long, so scrolling stays light. */
export type ScreenshotListItem = Omit<ScreenshotRow, 'text' | 'phash'>;

export const LIST_COLUMNS = `s.id, s.asset_id, s.uri, s.taken_at, s.width, s.height, s.byte_size,
  s.category, s.is_favorite, s.status`;

/** Stores finished work from the native engine. Safe to repeat with the same results. */
export async function saveIndexResults(
  db: Database,
  results: readonly IndexResult[],
): Promise<void> {
  if (results.length === 0) return;
  await db.write(async (tx) => {
    for (const result of results) {
      if (result.error === null) {
        await tx.runAsync(
          `UPDATE screenshots SET text = ?, phash = ?, width = ?, height = ?, status = ?,
             rules_version = 0 WHERE id = ?`,
          [
            result.text.normalize('NFC'),
            result.hash,
            result.width,
            result.height,
            ScreenshotStatus.Indexed,
            result.id,
          ],
        );
      } else {
        await tx.runAsync('UPDATE screenshots SET status = ? WHERE id = ?', [
          ScreenshotStatus.Failed,
          result.id,
        ]);
      }
    }
  });
}

export async function countScreenshots(db: Database): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM screenshots', []);
  return row?.n ?? 0;
}
