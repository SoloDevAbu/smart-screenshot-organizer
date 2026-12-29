import type { Database, Reader } from './types';

export async function getSetting(db: Reader, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    [key],
  );
  return row?.value ?? null;
}

/** `null` removes the setting. */
export async function setSetting(db: Database, key: string, value: string | null): Promise<void> {
  await db.write((tx) =>
    value === null
      ? tx.runAsync('DELETE FROM settings WHERE key = ?', [key])
      : tx.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]),
  );
}
