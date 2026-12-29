import { ONLY_IN_CLOUD, type IndexResult, type QueueItem } from '@engine';

import { ScreenshotStatus, type Database, type Reader, type ScreenshotRow } from './types';

/** Columns lists need. Leaves out `text`, which can be long, so scrolling stays light. */
export type ScreenshotListItem = Omit<ScreenshotRow, 'text' | 'phash' | 'is_available'>;

export const LIST_COLUMNS = `s.id, s.asset_id, s.uri, s.taken_at, s.modified_at, s.width, s.height, s.byte_size,
  s.category, s.is_favorite, s.status`;

/** Which version of which image a row stands for now. Changes when it has to be read again. */
const STAMP = `modified_at || '@' || COALESCE(asset_id, '')`;

/** Without access to photos, the app can only show what other apps shared with it. */
export type Shown = 'all' | 'imported';
export const isShown = (shown: Shown) =>
  shown === 'all' ? 'is_available = 1' : 'is_available = 1 AND asset_id IS NULL';

/** Every screenshot that has not been read, the newest first. */
export async function listPending(db: Reader, shown: Shown = 'all'): Promise<QueueItem[]> {
  return db.getAllAsync<QueueItem>(
    `SELECT id, ${STAMP} AS stamp, uri FROM screenshots WHERE status = 0 AND ${isShown(shown)}
     ORDER BY taken_at DESC, id DESC`,
    [],
  );
}

/**
 * Stores finished work from the native engine. Safe to repeat with the same results. Leaves out
 * results about an older version of an image, which stays in line to be read again.
 */
export async function saveIndexResults(
  db: Database,
  results: readonly IndexResult[],
): Promise<void> {
  if (results.length === 0) return;
  await db.write(async (tx) => {
    for (const result of results) {
      if (result.error === null) {
        await tx.runAsync(
          `UPDATE screenshots SET text = ?, phash = ?, width = ?, height = ?,
             byte_size = COALESCE(?, byte_size), status = ?, rules_version = 0
           WHERE id = ? AND ${STAMP} = ?`,
          [
            result.text.normalize('NFC'),
            result.hash,
            result.width,
            result.height,
            result.byteSize ?? null,
            ScreenshotStatus.Indexed,
            result.id,
            result.stamp,
          ],
        );
      } else {
        await tx.runAsync(`UPDATE screenshots SET status = ? WHERE id = ? AND ${STAMP} = ?`, [
          result.error === ONLY_IN_CLOUD ? ScreenshotStatus.OnlyInCloud : ScreenshotStatus.Failed,
          result.id,
          result.stamp,
        ]);
      }
    }
  });
}

export async function countScreenshots(db: Database): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM screenshots WHERE is_available = 1',
    [],
  );
  return row?.n ?? 0;
}

/** Newest first. Pass the last item of the previous page to get the next one. */
export async function listScreenshots(
  db: Reader,
  limit: number,
  after?: Pick<ScreenshotListItem, 'id' | 'taken_at'>,
  shown: Shown = 'all',
): Promise<ScreenshotListItem[]> {
  return db.getAllAsync<ScreenshotListItem>(
    `SELECT ${LIST_COLUMNS} FROM screenshots s
     WHERE ${isShown(shown)} AND (s.taken_at, s.id) < (?, ?)
     ORDER BY s.taken_at DESC, s.id DESC LIMIT ?`,
    [after?.taken_at ?? Number.MAX_SAFE_INTEGER, after?.id ?? 0, limit],
  );
}

export async function listScreenshotIds(db: Reader, shown: Shown = 'all'): Promise<number[]> {
  const rows = await db.getAllAsync<{ id: number }>(
    `SELECT id FROM screenshots WHERE ${isShown(shown)}`,
    [],
  );
  return rows.map((row) => row.id);
}

/** Those of `ids` that the app can still see. */
export async function filterAvailable(db: Reader, ids: readonly number[]): Promise<number[]> {
  const rows = await db.getAllAsync<{ id: number }>(
    `SELECT id FROM screenshots
     WHERE is_available = 1 AND id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(ids)],
  );
  return rows.map((row) => row.id);
}

/** What it takes to find the images themselves. */
export type Original = Pick<ScreenshotRow, 'id' | 'asset_id' | 'uri'>;

/** Leaves out hidden ones, because nobody can tell whether those still exist. */
export const listOriginals = (db: Reader, ids: readonly number[]) =>
  db.getAllAsync<Original>(
    `SELECT id, asset_id, uri FROM screenshots
     WHERE is_available = 1 AND id IN (SELECT value FROM json_each(?))
     ORDER BY taken_at DESC, id DESC`,
    [JSON.stringify(ids)],
  );

export async function getScreenshot(db: Reader, id: number): Promise<ScreenshotRow | null> {
  return db.getFirstAsync<ScreenshotRow>(
    `SELECT ${LIST_COLUMNS}, s.text, s.phash, s.is_available FROM screenshots s WHERE s.id = ?`,
    [id],
  );
}
