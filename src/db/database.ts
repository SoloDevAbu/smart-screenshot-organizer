import { openDatabaseAsync } from 'expo-sqlite';

import { getDatabaseDirectory } from '@engine';

import { createDatabase } from './connection';
import { migrate } from './migrations';
import type { Database } from './types';

async function open(): Promise<Database> {
  const connection = await openDatabaseAsync(
    'organizer.db',
    undefined,
    await getDatabaseDirectory(),
  );
  try {
    const db = await createDatabase(connection);
    await migrate(db);
    return db;
  } catch (error) {
    await connection.closeAsync();
    throw error;
  }
}

let opened: Promise<Database> | null = null;

/** The app's single database connection. A failed open is not cached, so callers can retry. */
export function getDatabase(): Promise<Database> {
  opened ??= open().catch((error: unknown) => {
    opened = null;
    throw error;
  });
  return opened;
}
