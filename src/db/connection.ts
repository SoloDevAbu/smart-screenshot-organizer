import type { Database, Writer } from './types';

/**
 * Connection settings, tuned for low memory: a 2 MB page cache, and a write-ahead log that is cut
 * back to 1 MB. Short-lived tables stay in memory. `secure_delete` overwrites removed text so it cannot be recovered from the file.
 */
const PRAGMAS = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA secure_delete = ON;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -2048;
  PRAGMA journal_size_limit = 1048576;
`;

/**
 * Wraps the one SQLite connection. Transactions are queued here instead of using Expo's exclusive
 * ones, which open a new connection each time: slower, and without the settings above.
 */
export async function createDatabase(connection: Writer): Promise<Database> {
  await connection.execAsync(PRAGMAS);
  let queue: Promise<unknown> = Promise.resolve();

  async function transaction<T>(task: (tx: Writer) => Promise<T>): Promise<T> {
    await connection.execAsync('BEGIN IMMEDIATE');
    try {
      const result = await task(connection);
      await connection.execAsync('COMMIT');
      return result;
    } catch (error) {
      // SQLite may have rolled back by itself; the first error is the one that matters.
      await connection.execAsync('ROLLBACK').catch(() => undefined);
      throw error;
    }
  }

  return {
    getAllAsync: (sql, params) => connection.getAllAsync(sql, params),
    getFirstAsync: (sql, params) => connection.getFirstAsync(sql, params),
    write(task) {
      const result = queue.then(() => transaction(task));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}
