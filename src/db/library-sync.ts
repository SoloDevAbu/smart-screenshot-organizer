import type { Database } from './types';

export interface SyncResult {
  /** Whether any list would look different now. */
  hasChanged: boolean;
  /** Whether there may be images that have to be read, or whose address changed. */
  needsIndexing: boolean;
}

export interface Listing {
  /** What `listScreenshots` of the engine returned. */
  json: string;
  /** Goes in front of the asset id to form the address. */
  uriPrefix: string;
  /** False when the person shares only some photos: a missing image may still exist then. */
  isComplete: boolean;
}

/**
 * Makes the `screenshots` table match the phone. All steps run inside SQLite, so a library of 10,000
 * never exists as JavaScript objects.
 */
export async function syncLibrary(db: Database, listing: Listing): Promise<SyncResult> {
  const { json, uriPrefix, isComplete } = listing;
  return db.write(async (tx) => {
    const run = async (sql: string, params: (string | number)[] = []) =>
      (await tx.runAsync(sql, params)).changes;

    await tx.execAsync(`
      DROP TABLE IF EXISTS temp.listed;
      DROP TABLE IF EXISTS temp.moved;
      CREATE TEMP TABLE listed (
        asset_id TEXT PRIMARY KEY, taken_at INTEGER, modified_at INTEGER, width INTEGER,
        height INTEGER, byte_size INTEGER
      ) WITHOUT ROWID;
    `);
    await run(
      `INSERT OR IGNORE INTO temp.listed
       SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5
       FROM json_each(?)`,
      [json],
    );

    // Android gives ids to other images when it rebuilds its media index. Such rows let go of the id.
    const reused = await run(
      `UPDATE screenshots SET asset_id = 'gone:' || id WHERE id IN (
         SELECT s.id FROM temp.listed l JOIN screenshots s ON s.asset_id = l.asset_id
         WHERE l.taken_at <> s.taken_at AND l.byte_size <> s.byte_size AND s.byte_size > 0)`,
    );

    // The same image under a new id: moved to another folder, or the index was rebuilt. Following it
    // keeps its tags, text and reminders. Skipped when more than one image would fit.
    await tx.execAsync(`
      CREATE TEMP TABLE moved AS
      SELECT min(s.id) AS id, min(l.asset_id) AS asset_id, min(l.modified_at) AS modified_at
      FROM temp.listed l JOIN screenshots s ON s.taken_at = l.taken_at AND s.byte_size = l.byte_size
      WHERE s.byte_size > 0 AND s.asset_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM temp.listed x WHERE x.asset_id = s.asset_id)
        AND NOT EXISTS (SELECT 1 FROM screenshots y WHERE y.asset_id = l.asset_id)
      GROUP BY l.taken_at, l.byte_size HAVING count(*) = 1;
    `);
    const moved = await run(
      `UPDATE screenshots SET asset_id = m.asset_id, uri = ? || m.asset_id,
         modified_at = m.modified_at
       FROM temp.moved m WHERE m.id = screenshots.id`,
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
    const missing = await run(
      isComplete
        ? `DELETE FROM screenshots WHERE ${isMissing}`
        : `UPDATE screenshots SET is_available = 0 WHERE is_available = 1 AND ${isMissing}`,
    );
    const added = await run(
      `INSERT INTO screenshots (asset_id, uri, taken_at, modified_at, width, height, byte_size)
       SELECT asset_id, ? || asset_id, taken_at, modified_at, width, height, COALESCE(byte_size, 0)
       FROM temp.listed l
       WHERE NOT EXISTS (SELECT 1 FROM screenshots s WHERE s.asset_id = l.asset_id)`,
      [uriPrefix],
    );
    await tx.execAsync('DROP TABLE temp.listed; DROP TABLE temp.moved;');
    return {
      hasChanged: reused + moved + edited + returned + missing + added > 0,
      needsIndexing: moved + edited + returned + added > 0,
    };
  });
}
