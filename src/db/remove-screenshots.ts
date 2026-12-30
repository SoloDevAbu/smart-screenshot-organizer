import type { SqlValue, Writer } from './types';

/** From here on, writing the search index anew is quicker than wiping rows out of it one by one. */
const MANY = 50;

/**
 * Deletes the screenshots that fit the condition, with everything that belongs to them. Resolves
 * with how many. Every deletion has to come through here: their text must not stay in the search
 * index, and the usual way to make sure of that takes several milliseconds per screenshot. For many
 * of them the index is made anew from the texts that stay. Do not replace that with "optimize",
 * which can leave deleted text in the file.
 */
export async function removeScreenshots(
  tx: Writer,
  where: string,
  params: SqlValue[],
): Promise<number> {
  const row = await tx.getFirstAsync<{ n: number }>(
    `SELECT count(*) AS n FROM screenshots WHERE ${where}`,
    params,
  );
  if (!row?.n) return 0;
  const isMany = row.n >= MANY;
  if (isMany) {
    await tx.execAsync(
      "INSERT INTO screenshots_fts (screenshots_fts, rank) VALUES ('secure-delete', 0)",
    );
  }
  const { changes } = await tx.runAsync(`DELETE FROM screenshots WHERE ${where}`, params);
  if (isMany) {
    await tx.execAsync(`
      INSERT INTO screenshots_fts (screenshots_fts) VALUES ('rebuild');
      INSERT INTO screenshots_fts (screenshots_fts, rank) VALUES ('secure-delete', 1);
    `);
  }
  return changes;
}
