/** @jest-environment node */
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openTestDatabase } from '@/test/node-database';

import { migrate } from './migrations';
import { removeScreenshots } from './remove-screenshots';
import type { Database } from './types';

const TOTAL = 400;
/** A word that is only in this one screenshot. */
const wordOf = (id: number) =>
  `w${createHash('sha256').update(String(id)).digest('hex').slice(0, 16)}`;

let folder: string;
let db: Database;
let close: () => void;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'remove-'));
  ({ db, close } = await openTestDatabase(new DatabaseSync(join(folder, 'organizer.db'))));
  await migrate(db);
  // Written in several steps, so that the search index has several parts, like in the app.
  for (let from = 1; from <= TOTAL; from += 20) {
    await db.write(async (tx) => {
      for (let id = from; id < from + 20; id += 1) {
        await tx.runAsync('INSERT INTO screenshots (id, uri, taken_at) VALUES (?, ?, ?)', [
          id,
          id,
          id,
        ]);
        await tx.runAsync('UPDATE screenshots SET text = ? WHERE id = ?', [
          `${wordOf(id)} shared${id % 7}`,
          id,
        ]);
      }
    });
  }
});
afterEach(() => {
  close();
  rmSync(folder, { recursive: true });
});

const remove = (where: string, ...params: number[]) =>
  db.write((tx) => removeScreenshots(tx, where, params));
const find = async (words: string) =>
  (
    await db.getAllAsync<{ rowid: number }>(
      'SELECT rowid FROM screenshots_fts WHERE screenshots_fts MATCH ? ORDER BY rowid',
      [words],
    )
  ).map((row) => row.rowid);
/** Without its first letters: the index leaves out what a word has in common with the one before. */
async function isInFiles(id: number): Promise<boolean> {
  await db.emptyLog();
  const end = wordOf(id).slice(-10);
  return readdirSync(folder).some((name) => readFileSync(join(folder, name)).includes(end));
}
const usesSecureDelete = async () =>
  (
    await db.getFirstAsync<{ v: number }>(
      "SELECT v FROM screenshots_fts_config WHERE k = 'secure-delete'",
      [],
    )
  )?.v === 1;
const isIndexCorrect = () =>
  db.write((tx) =>
    tx.execAsync(
      "INSERT INTO screenshots_fts (screenshots_fts, rank) VALUES ('integrity-check', 1)",
    ),
  );

it.each([
  ['a few', 'id > 100 AND id <= 105', 5],
  ['many', 'id > 100 AND id <= 300', 200],
])('leaves nothing of %s in the search index or the files', async (_name, where, count) => {
  expect(await isInFiles(103)).toBe(true);
  expect(await remove(where)).toBe(count);
  expect(await find(wordOf(103))).toEqual([]);
  expect(await find(wordOf(99))).toEqual([99]);
  expect((await find('shared3')).every((id) => id <= 100 || id > 100 + count)).toBe(true);
  await isIndexCorrect();
  expect(await usesSecureDelete()).toBe(true);
  expect(await isInFiles(103)).toBe(false);
});

it('leaves nothing when almost everything goes', async () => {
  expect(await remove('id < ?', TOTAL)).toBe(TOTAL - 1);
  expect(await find('shared*')).toEqual([TOTAL]);
  await isIndexCorrect();
  expect(await isInFiles(1)).toBe(false);
  expect(await isInFiles(TOTAL)).toBe(true);
});

it('removes everything', async () => {
  expect(await remove('id > ?', 0)).toBe(TOTAL);
  expect(await find('shared*')).toEqual([]);
  expect(await isInFiles(103)).toBe(false);
  expect(await remove('id > ?', 0)).toBe(0);
});

it('wipes text as before after a deletion that failed', async () => {
  await expect(
    db.write(async (tx) => {
      await removeScreenshots(tx, 'id <= 200', []);
      throw new Error('no space left');
    }),
  ).rejects.toThrow('no space left');
  expect(await find(wordOf(103))).toEqual([103]);
  expect(await usesSecureDelete()).toBe(true);
  await remove('id = 103');
  await isIndexCorrect();
  expect(await isInFiles(103)).toBe(false);
});
