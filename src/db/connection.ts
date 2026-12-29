import type { Database, Writer } from './types';

/**
 * Connection settings, tuned for low memory: a 2 MB page cache, and a write-ahead log that is cut
 * back to 1 MB. Short-lived tables stay in memory. `secure_delete` overwrites removed text so it
 * cannot be recovered from the file. The log can still have it, so each start empties the log.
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

const EMPTY_LOG = 'PRAGMA wal_checkpoint(TRUNCATE)';

/**
 * Wraps the one SQLite connection. Transactions are queued here instead of using Expo's exclusive
 * ones, which open a new connection each time: slower, and without the settings above.
 */
export async function createDatabase(connection: Writer): Promise<Database> {
  await connection.execAsync(PRAGMAS);
  // Not one of the settings, because it fails on a phone without free storage.
  await connection.execAsync(EMPTY_LOG).catch(() => undefined);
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

  /** SQLite refuses this while a read is running, and reads do not wait in the queue. */
  async function emptyLog(): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await connection.execAsync(EMPTY_LOG);
      } catch (error) {
        if (attempt === 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    getAllAsync: (sql, params) => connection.getAllAsync(sql, params),
    getFirstAsync: (sql, params) => connection.getFirstAsync(sql, params),
    write: (task) => enqueue(() => transaction(task)),
    emptyLog: () => enqueue(emptyLog),
  };
}
