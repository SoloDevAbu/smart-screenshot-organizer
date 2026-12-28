import { DatabaseSync } from 'node:sqlite';

import { createDatabase } from '@/db/connection';
import type { Database, Writer } from '@/db/types';

/** A real SQLite database (with FTS5) for tests, behind the same interface as the app's. */
export async function openTestDatabase(path = ':memory:'): Promise<{
  db: Database;
  close: () => void;
}> {
  const sqlite = new DatabaseSync(path);
  const connection: Writer = {
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, params) => {
      const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...params);
      return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
    },
    getAllAsync: async <T>(sql: string, params: (string | number | null)[]) =>
      sqlite.prepare(sql).all(...params) as T[],
    getFirstAsync: async <T>(sql: string, params: (string | number | null)[]) =>
      (sqlite.prepare(sql).get(...params) as T | undefined) ?? null,
  };
  return { db: await createDatabase(connection), close: () => sqlite.close() };
}
