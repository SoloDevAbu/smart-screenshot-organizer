/** @jest-environment node */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { Asset } from 'expo-media-library';
import { Platform } from 'react-native';

import { findExisting } from '@engine';
import { migrate } from '@/db/migrations';
import { countScreenshots } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { resetVault, vault } from './fake-vault';
import { moveToVault } from './move-to-vault';

jest.mock('@vault', () => jest.requireActual('./fake-vault'));
jest.mock('expo-media-library', () => ({
  Asset: Object.assign(
    jest.fn(() => ({ getFilename: async () => 'secret.png' })),
    { delete: jest.fn() },
  ),
}));
jest.mock('@/features/library/library-store', () => ({ reloadLibrary: async () => undefined }));

const SECRET = 'pelican passport 7731';
const row = { id: 1, asset_id: '10', uri: 'content://10', taken_at: 5 };
let folder: string;
let sqlite: DatabaseSync;
let db: Database;
let close: () => void;

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  folder = mkdtempSync(join(tmpdir(), 'vault-'));
  sqlite = new DatabaseSync(join(folder, 'test.db'));
  ({ db, close } = await openTestDatabase(sqlite));
  await migrate(db);
  await db.write((tx) =>
    tx.runAsync(
      'INSERT INTO screenshots (id, asset_id, uri, taken_at, text, status) VALUES (?,?,?,?,?,1)',
      [1, '10', 'content://10', 5, SECRET],
    ),
  );
  resetVault({ exists: true, items: [] });
  jest.mocked(Asset.delete).mockReset().mockResolvedValue(undefined);
  jest.mocked(findExisting).mockReset().mockResolvedValue([]);
});
afterEach(() => {
  close();
  rmSync(folder, { recursive: true });
});

const filesWith = (text: string) =>
  ['test.db', 'test.db-wal'].filter(
    (name) => existsSync(join(folder, name)) && readFileSync(join(folder, name)).includes(text),
  );

it('moves the screenshot and leaves its text in no database file', async () => {
  expect(filesWith('pelican')).not.toEqual([]);
  expect(await moveToVault(db, row)).toBe('moved');
  expect(vault).toMatchObject({ isOpen: false, items: [{ name: 'secret.png', takenAt: 5 }] });
  expect(await countScreenshots(db)).toBe(0);
  expect(filesWith('pelican')).toEqual([]);
  expect(filesWith('7731')).toEqual([]);
  expect(statSync(join(folder, 'test.db-wal')).size).toBe(0);
});

it('takes the copy back when the person keeps the original', async () => {
  jest.mocked(Asset.delete).mockRejectedValue(new Error("User didn't grant write permission"));
  jest.mocked(findExisting).mockResolvedValue(['10']);
  expect(await moveToVault(db, row)).toBe('cancelled');
  expect(vault.items).toEqual([]);
  expect(await countScreenshots(db)).toBe(1);
});

it('takes the copy back when the original could not be deleted', async () => {
  jest.mocked(Asset.delete).mockRejectedValue(new Error('Read-only card'));
  jest.mocked(findExisting).mockResolvedValue(['10']);
  await expect(moveToVault(db, row)).rejects.toThrow('Read-only card');
  expect(vault.items).toEqual([]);
});

it('keeps the copy and says so when nobody knows whether the original is gone', async () => {
  jest.mocked(findExisting).mockRejectedValue(new Error('No answer'));
  await expect(moveToVault(db, row)).rejects.toThrow('The vault has a copy');
  expect(vault.items).toHaveLength(1);
});

it('forgets the text when only the first attempt to check the photo fails', async () => {
  jest.mocked(findExisting).mockRejectedValueOnce(new Error('No answer'));
  expect(await moveToVault(db, row)).toBe('moved');
  expect(await countScreenshots(db)).toBe(0);
  expect(filesWith('pelican')).toEqual([]);
});

it('does not move a screenshot that is being read again', async () => {
  await db.write((tx) => tx.execAsync('UPDATE screenshots SET status = 0'));
  await expect(moveToVault(db, row)).rejects.toThrow('still being read');
  expect(Asset.delete).not.toHaveBeenCalled();
  expect(vault.items).toEqual([]);
});

it('waits for a read that is still running', async () => {
  await db.write((tx) =>
    tx.execAsync("INSERT INTO screenshots (id, uri, taken_at) VALUES (2, 'a', 1), (3, 'b', 1)"),
  );
  const reading = sqlite.prepare('SELECT id FROM screenshots').iterate();
  reading.next();
  setTimeout(() => reading.return?.(), 150);
  expect(await moveToVault(db, row)).toBe('moved');
  expect(filesWith('pelican')).toEqual([]);
});

it.each([
  ['cancelled', { confirms: false }],
  ['not-ready', { exists: false }],
  ['not-ready', { isKeyLost: true }],
  ['not-ready', { isCodeSeen: false }],
])('answers %s and touches nothing for %j', async (answer, state) => {
  Object.assign(vault, state);
  expect(await moveToVault(db, row)).toBe(answer);
  expect(Asset.delete).not.toHaveBeenCalled();
  expect(vault.items).toEqual([]);
});
