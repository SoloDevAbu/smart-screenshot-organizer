/** @jest-environment node */
import { openTestDatabase } from '@/test/node-database';

import { DatabaseTooNewError, migrate, MIGRATIONS } from './migrations';
import { countScreenshots, listPending, saveIndexResults } from './screenshots';
import { toFtsQuery } from './search-query';
import type { Database } from './types';
import { EMPTY_REQUEST, search } from '@/features/search/search';

let db: Database;
let close: () => void;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
});
afterEach(() => close());

const version = async () =>
  (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []))?.user_version;

const add = (id: number, takenAt = id) =>
  db.write((tx) =>
    tx.runAsync('INSERT INTO screenshots (id, uri, taken_at) VALUES (?, ?, ?)', [
      id,
      `file:///${id}.png`,
      takenAt,
    ]),
  );

const result = (id: number, text: string) => ({
  id,
  stamp: '0@',
  text,
  hash: 'ffffffffffffffff',
  width: 1080,
  height: 2400,
  error: null,
});

describe('migrate', () => {
  it('creates the newest schema and can run again', async () => {
    await migrate(db);
    await migrate(db);
    expect(await version()).toBe(MIGRATIONS.length);
    expect(await db.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);
  });

  it('keeps data and the old version when an upgrade fails', async () => {
    await migrate(db);
    await add(1);
    const broken = [...MIGRATIONS, 'DELETE FROM screenshots; SELECT * FROM missing;'];
    await expect(migrate(db, broken)).rejects.toThrow('missing');
    expect(await version()).toBe(MIGRATIONS.length);
    expect(await countScreenshots(db)).toBe(1);
  });

  it('refuses a database from a newer app', async () => {
    await migrate(db, [...MIGRATIONS, 'SELECT 1;']);
    await expect(migrate(db)).rejects.toThrow(DatabaseTooNewError);
  });
});

describe('write', () => {
  beforeEach(() => migrate(db));

  it('runs transactions one at a time and undoes only the failed one', async () => {
    const outcomes = await Promise.allSettled([
      add(1),
      db.write(async (tx) => {
        await tx.runAsync('DELETE FROM screenshots', []);
        throw new Error('stop');
      }),
      add(2),
    ]);
    expect(outcomes.map((o) => o.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(await countScreenshots(db)).toBe(2);
  });

  it('never gives an old id to a new screenshot', async () => {
    await add(7);
    const id = await db.write(async (tx) => {
      await tx.runAsync('DELETE FROM screenshots', []);
      const added = await tx.runAsync(
        "INSERT INTO screenshots (uri, taken_at) VALUES ('b', 1)",
        [],
      );
      return added.lastInsertRowId;
    });
    expect(id).toBe(8);
  });

  it('removes everything attached to a deleted screenshot', async () => {
    await add(1);
    await db.write(async (tx) => {
      await tx.execAsync(`
        INSERT INTO tags VALUES (1, 'Work');
        INSERT INTO screenshot_tags VALUES (1, 1);
        INSERT INTO entities (screenshot_id, kind, value, label) VALUES (1, 'url', 'a', 'a');
        INSERT INTO reminders (screenshot_id, fire_at) VALUES (1, 5);
        DELETE FROM screenshots WHERE id = 1;
      `);
    });
    for (const table of ['screenshot_tags', 'entities', 'reminders']) {
      expect(await db.getAllAsync(`SELECT * FROM ${table}`, [])).toEqual([]);
    }
  });
});

describe('search', () => {
  beforeEach(async () => {
    await migrate(db);
    for (const id of [1, 2, 3]) await add(id);
    await saveIndexResults(db, [
      result(1, 'Payment successful to Corner Bookshop'),
      result(2, 'Boarding pass for Café Airlines'),
      { id: 3, stamp: '0@', error: 'Not a readable image' },
    ]);
  });

  const ids = async (query: string) =>
    (await search(db, { ...EMPTY_REQUEST, text: query })).items.map((row) => row.id);

  it('matches unfinished words, any case and missing accents', async () => {
    expect(await ids('PAY book')).toEqual([1]);
    expect(await ids('cafe')).toEqual([2]);
    expect(await ids('payment airlines')).toEqual([]);
  });

  it('follows changed and deleted text', async () => {
    await saveIndexResults(db, [result(1, 'Something else')]);
    expect(await ids('payment')).toEqual([]);
    await db.write((tx) => tx.runAsync('DELETE FROM screenshots WHERE id = 1', []));
    expect(await ids('something')).toEqual([]);
    await db.write((tx) =>
      tx.execAsync("INSERT INTO screenshots_fts (screenshots_fts) VALUES ('integrity-check')"),
    );
  });

  it('finds symbols exactly as they were read', async () => {
    await saveIndexResults(db, [result(1, 'Area 45 m\u00b2, Cafe\u0301')]);
    expect(await ids('m\u00b2')).toEqual([1]);
    expect((await ids('caf\u00e9')).sort()).toEqual([1, 2]);
  });

  it('treats search operators as plain words', async () => {
    expect(toFtsQuery('a" OR b* NEAR(')).toBe('"a"* "OR"* "b"* "NEAR"*');
    expect(await ids('"*(')).toEqual([]);
    expect(await ids('payment" OR "cafe')).toEqual([]);
  });

  it('ignores results about an older version of the image', async () => {
    await db.write((tx) =>
      tx.runAsync('UPDATE screenshots SET modified_at = 9, status = 0 WHERE id = 1', []),
    );
    await saveIndexResults(db, [result(1, 'outdated')]);
    await saveIndexResults(db, [{ id: 1, stamp: '0@', error: 'Not a readable image' }]);
    expect(await ids('outdated')).toEqual([]);
    expect(await listPending(db)).toEqual([{ id: 1, stamp: '9@', uri: 'file:///1.png' }]);
  });

  it('records failures', async () => {
    const row = await db.getFirstAsync('SELECT status FROM screenshots WHERE id = 3', []);
    expect(row).toEqual({ status: 2 });
  });
});
