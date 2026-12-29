/** @jest-environment node */
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openTestDatabase } from '@/test/node-database';

import { migrate, MIGRATIONS } from './migrations';
import type { Reader } from './types';

// What a person can have in the app since its first version. An upgrade must not lose any of it.
const CONTENT = `
  INSERT INTO screenshots (id, asset_id, uri, taken_at, phash, text, category, category_is_manual, is_favorite, status)
    VALUES (3, '30', 'content://30', 1000, 'aa', 'Hotel in Lisbon', 'travel', 1, 1, 1),
           (9, '90', 'content://90', 2000, NULL, '', 'other', 0, 0, 0);
  INSERT INTO entities (screenshot_id, kind, value, label) VALUES (3, 'price', 'EUR 90', '90 €');
  INSERT INTO tags (id, name) VALUES (1, 'Work');
  INSERT INTO screenshot_tags VALUES (3, 1);
  INSERT INTO collections (id, name, is_pinned, created_at) VALUES (1, 'Summer', 1, 5);
  INSERT INTO collection_items VALUES (1, 3, 6);
  INSERT INTO reminders (screenshot_id, fire_at, note) VALUES (3, 4102444800000, 'Book it');
  INSERT INTO cleanup_dismissals VALUES (9, 'old');
  INSERT INTO settings VALUES ('library-state', 'x');
`;

const readAll = async (db: Reader) => {
  const all: Record<string, unknown[]> = {};
  for (const [table, columns] of Object.entries({
    screenshots:
      'id, asset_id, uri, taken_at, phash, text, category, category_is_manual, is_favorite, status',
    entities: 'screenshot_id, kind, value, label',
    tags: 'id, name',
    screenshot_tags: 'screenshot_id, tag_id',
    collections: 'id, name, is_pinned, created_at',
    collection_items: 'collection_id, screenshot_id, added_at',
    reminders: 'screenshot_id, fire_at, note, is_done',
    cleanup_dismissals: 'screenshot_id, reason',
    settings: 'key, value',
  })) {
    all[table] = await db.getAllAsync(`SELECT ${columns} FROM ${table} ORDER BY 1, 2`, []);
  }
  return all;
};

const OLD_VERSIONS = MIGRATIONS.slice(1).map((_, index) => index + 1);

it.each(OLD_VERSIONS)('keeps everything when upgrading from version %i', async (version) => {
  const { db, close } = await openTestDatabase();
  await migrate(db, MIGRATIONS.slice(0, version));
  await db.write((tx) => tx.execAsync(CONTENT));
  const before = await readAll(db);

  await migrate(db);
  expect(await readAll(db)).toEqual(before);
  expect(await db.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);
  expect(await db.getAllAsync('PRAGMA integrity_check', [])).toEqual([{ integrity_check: 'ok' }]);
  // Search still finds the text, and its index still matches the table.
  const found = await db.getAllAsync(
    "SELECT rowid AS id FROM screenshots_fts WHERE screenshots_fts MATCH 'lisbon'",
    [],
  );
  expect(found).toEqual([{ id: 3 }]);
  await db.write((tx) =>
    tx.execAsync(
      "INSERT INTO screenshots_fts (screenshots_fts, rank) VALUES ('integrity-check', 1)",
    ),
  );
  close();
});

it('loses nothing when the app is killed at any moment of an upgrade', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'upgrade-'));
  const file = join(folder, 'app.db');
  const sqlite = new DatabaseSync(file);
  const { db, close } = await openTestDatabase(sqlite);
  await migrate(db, MIGRATIONS.slice(0, 1));
  await db.write((tx) => tx.execAsync(CONTENT));
  const before = await readAll(db);

  // Copying the files between two commands leaves what a killed app leaves.
  const copies: string[] = [];
  const exec = sqlite.exec.bind(sqlite);
  const copy = () => {
    const target = join(folder, `killed-${copies.length}.db`);
    for (const end of ['', '-wal']) {
      if (existsSync(file + end)) copyFileSync(file + end, target + end);
    }
    copies.push(target);
  };
  jest.spyOn(sqlite, 'exec').mockImplementation((sql) => {
    copy();
    exec(sql);
    copy();
  });
  await migrate(db);
  close();

  // Begin, upgrade and commit, for each step.
  expect(copies).toHaveLength((MIGRATIONS.length - 1) * 3 * 2);
  for (const path of copies) {
    const killed = await openTestDatabase(new DatabaseSync(path));
    await migrate(killed.db);
    expect(await readAll(killed.db)).toEqual(before);
    killed.close();
  }
  rmSync(folder, { recursive: true });
});
