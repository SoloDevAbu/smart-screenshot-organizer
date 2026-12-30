import { removeScreenshots } from './remove-screenshots';
import type { Database } from './types';

/**
 * Makes the rows of shared-in images match the files that the app keeps. The files decide, so a
 * crash between saving a file and its row, or between deleting them, repairs itself. `items` comes
 * from `listImported`. Resolves with whether anything was added or removed.
 */
export async function syncImported(
  db: Database,
  items: string,
): Promise<{ added: number; removed: number }> {
  return db.write(async (tx) => {
    const removed = await removeScreenshots(
      tx,
      'asset_id IS NULL AND uri NOT IN (SELECT value ->> 0 FROM json_each(?))',
      [items],
    );
    const { changes: added } = await tx.runAsync(
      `INSERT INTO screenshots (uri, taken_at, modified_at, byte_size)
       SELECT value ->> 0, value ->> 1, value ->> 1, value ->> 2 FROM json_each(?)
       WHERE value ->> 0 NOT IN (SELECT uri FROM screenshots WHERE asset_id IS NULL)`,
      [items],
    );
    return { added, removed };
  });
}
