import type { PhoneListing } from '@engine';

import { removeScreenshots } from './remove-screenshots';
import { getSetting } from './settings';
import type { Database } from './types';

/** Setting: the `index` of the last listing. */
const LAST_INDEX = 'library-index';

export interface SyncResult {
  /** Whether any list would look different now. */
  hasChanged: boolean;
  /** Whether there may be images that have to be read, or whose address changed. */
  needsIndexing: boolean;
}

export interface Listing extends PhoneListing {
  /** Goes in front of the asset id to form the address. */
  uriPrefix: string;
  /** False when the person shares only some photos: a missing image may still exist then. */
  isEverythingShared: boolean;
}

/**
 * Makes the `screenshots` table match the phone. All steps run inside SQLite, so a library of 10,000
 * never exists as JavaScript objects.
 */
export async function syncLibrary(db: Database, listing: Listing): Promise<SyncResult> {
  const { items, volumes, index, uriPrefix, isEverythingShared } = listing;
  return db.write(async (tx) => {
    const run = async (sql: string, params: (string | number)[] = []) =>
      (await tx.runAsync(sql, params)).changes;

    const lastIndex = await getSetting(tx, LAST_INDEX);
    const isRebuilt = lastIndex !== null && lastIndex !== index;
    await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [LAST_INDEX, index]);

    // Emptied, never dropped: SQLite cannot drop a table while anything else is being read.
    await tx.execAsync(`
      CREATE TEMP TABLE IF NOT EXISTS listed (
        asset_id TEXT PRIMARY KEY, taken_at INTEGER, modified_at INTEGER, width INTEGER,
        height INTEGER, byte_size INTEGER, volume TEXT
      ) WITHOUT ROWID;
      CREATE TEMP TABLE IF NOT EXISTS moved (id INTEGER PRIMARY KEY, asset_id TEXT);
      DELETE FROM temp.listed;
      DELETE FROM temp.moved;
    `);
    await run(
      `INSERT OR IGNORE INTO temp.listed
       SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5,
         value ->> 6
       FROM json_each(?)`,
      [items],
    );

    // Android can give ids to other images when it rebuilds its media index. Such rows let go of the
    // id. At any other time the id is certain, and different values mean that the image was edited.
    const reused = !isRebuilt
      ? 0
      : await run(
          `UPDATE screenshots SET asset_id = 'gone:' || id WHERE id IN (
         SELECT s.id FROM temp.listed l JOIN screenshots s ON s.asset_id = l.asset_id
         WHERE l.taken_at <> s.taken_at AND l.byte_size <> s.byte_size AND s.byte_size > 0)`,
        );

    // The same image under a new id: moved to another folder, or the index was rebuilt. Following it
    // keeps its tags, text and reminders. Skipped when more than one image would fit.
    await tx.execAsync(`
      INSERT INTO temp.moved SELECT min(s.id), min(l.asset_id)
      FROM temp.listed l JOIN screenshots s ON s.taken_at = l.taken_at AND s.byte_size = l.byte_size
      WHERE s.byte_size > 0 AND s.asset_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM temp.listed x WHERE x.asset_id = s.asset_id)
        AND NOT EXISTS (SELECT 1 FROM screenshots y WHERE y.asset_id = l.asset_id)
      GROUP BY l.taken_at, l.byte_size HAVING count(*) = 1;
    `);
    const moved = await run(
      `UPDATE screenshots SET asset_id = l.asset_id, uri = ? || l.asset_id, volume = l.volume,
         modified_at = l.modified_at, status = CASE status WHEN 2 THEN 0 ELSE status END
       FROM temp.moved m JOIN temp.listed l ON l.asset_id = m.asset_id
       WHERE m.id = screenshots.id`,
      [uriPrefix],
    );

    const edited = await run(
      `UPDATE screenshots SET modified_at = l.modified_at, taken_at = l.taken_at,
         width = l.width, height = l.height, byte_size = COALESCE(l.byte_size, screenshots.byte_size),
         status = 0
       FROM temp.listed l
       WHERE l.asset_id = screenshots.asset_id AND l.modified_at <> screenshots.modified_at`,
    );
    const returned = await run(
      `UPDATE screenshots SET is_available = 1, status = CASE status WHEN 2 THEN 0 ELSE status END
       WHERE is_available = 0 AND asset_id IN (SELECT asset_id FROM temp.listed)`,
    );
    const isMissing = `asset_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM temp.listed l WHERE l.asset_id = screenshots.asset_id)`;
    // Deleting a row also deletes its tags and reminders, so it has to be certain that the image is
    // gone. A new index can be incomplete at first, and a memory card can come back.
    const deleted =
      isEverythingShared && !isRebuilt
        ? await removeScreenshots(
            tx,
            `${isMissing} AND volume IN (SELECT value FROM json_each(?))`,
            [JSON.stringify(volumes)],
          )
        : 0;
    const hidden = await run(
      `UPDATE screenshots SET is_available = 0 WHERE is_available = 1 AND ${isMissing}`,
    );
    const added = await run(
      `INSERT INTO screenshots (asset_id, uri, taken_at, modified_at, width, height, byte_size,
         volume)
       SELECT asset_id, ? || asset_id, taken_at, modified_at, width, height, COALESCE(byte_size, 0),
         volume
       FROM temp.listed l
       WHERE NOT EXISTS (SELECT 1 FROM screenshots s WHERE s.asset_id = l.asset_id)`,
      [uriPrefix],
    );
    await tx.execAsync('DELETE FROM temp.listed; DELETE FROM temp.moved;');
    return {
      hasChanged: reused + moved + edited + returned + deleted + hidden + added > 0,
      needsIndexing: moved + edited + returned + added > 0,
    };
  });
}
