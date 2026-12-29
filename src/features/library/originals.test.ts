/** @jest-environment node */
import { Asset } from 'expo-media-library';

import { Alert, Platform } from 'react-native';

import { deleteImported, findExisting, listImported } from '@engine';
import { migrate } from '@/db/migrations';
import { countScreenshots } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { openTestDatabase } from '@/test/node-database';

import { deleteScreenshots, findLeft } from './originals';

jest.mock('expo-media-library', () => ({
  Asset: Object.assign(
    jest.fn((id: string) => ({ id })),
    { delete: jest.fn() },
  ),
}));
jest.mock('./library-store', () => ({
  reloadLibrary: jest.fn(),
  withImported: (task: () => unknown) => task(),
}));
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: 'android', Version: 36 },
}));

const rows = [1, 2].map((id) => ({ id, asset_id: `${id}0`, uri: `content://${id}0` }));
let db: Database;
let close: () => void;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
  await db.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (id, asset_id, uri, taken_at)
      VALUES (1, '10', 'content://10', 1), (2, '20', 'content://20', 2)`),
  );
  jest.mocked(Asset.delete).mockReset().mockResolvedValue(undefined);
});
afterEach(() => close());

it('asks once for all and removes the rows', async () => {
  jest.mocked(findExisting).mockResolvedValue([]);
  expect(await deleteScreenshots(db, rows)).toBe(true);
  expect(jest.mocked(Asset.delete).mock.calls).toEqual([
    [[{ id: 'content://10' }, { id: 'content://20' }]],
  ]);
  expect(await countScreenshots(db)).toBe(0);
});

it('changes nothing when the person declines', async () => {
  jest
    .mocked(Asset.delete)
    .mockRejectedValue(new Error("User didn't grant write permission to requested files."));
  jest.mocked(findExisting).mockResolvedValue(['10', '20']);
  expect(await deleteScreenshots(db, rows)).toBe(false);
  expect(await countScreenshots(db)).toBe(2);
});

it('keeps the rows of files that are still there', async () => {
  jest.mocked(findExisting).mockResolvedValue(['20']);
  await expect(deleteScreenshots(db, rows)).rejects.toThrow('could not be deleted');
  expect(await countScreenshots(db)).toBe(1);
});

it('reports other problems', async () => {
  jest.mocked(Asset.delete).mockRejectedValue(new Error('storage is broken'));
  jest.mocked(findExisting).mockResolvedValue(['10', '20']);
  await expect(deleteScreenshots(db, rows)).rejects.toThrow('storage is broken');
});

it('asks again for every 2,000, and stops when the person declines', async () => {
  const many = Array.from({ length: 4001 }, (_, index) => ({
    id: index + 10,
    asset_id: `a${index}`,
    uri: `content://a${index}`,
  }));
  jest.mocked(findExisting).mockImplementation(async (ids) => (ids.includes('a2000') ? ids : []));
  jest
    .mocked(Asset.delete)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("User didn't grant write permission to requested files."));
  expect(await deleteScreenshots(db, many)).toBe(false);
  expect(jest.mocked(Asset.delete).mock.calls.map(([assets]) => assets.length)).toEqual([
    2000, 2000,
  ]);
});

it('asks by itself on Android 10 and older, where the system does not', async () => {
  const replaced = jest.replaceProperty(Platform, 'Version', 29);
  jest.mocked(findExisting).mockResolvedValue([]);
  const answer = (index: number) =>
    jest
      .mocked(Alert.alert)
      .mockImplementationOnce((_title, _text, buttons) => buttons?.[index]?.onPress?.());
  answer(0);
  expect(await deleteScreenshots(db, rows)).toBe(false);
  expect(Asset.delete).not.toHaveBeenCalled();
  answer(1);
  expect(await deleteScreenshots(db, rows)).toBe(true);
  expect(Alert.alert).toHaveBeenCalledTimes(2);
  expect(Asset.delete).toHaveBeenCalledTimes(1);
  replaced.restore();
});

it('deletes shared-in images after its own question, and photos after that of the system', async () => {
  await db.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (id, uri, taken_at) VALUES (3, 'imported://a.png', 3)`),
  );
  const mixed = [...rows, { id: 3, asset_id: null, uri: 'imported://a.png' }];
  jest
    .mocked(Alert.alert)
    .mockImplementation((_title, _text, buttons) => buttons?.[1]?.onPress?.());

  jest.mocked(findExisting).mockResolvedValue(['10', '20']);
  jest.mocked(Asset.delete).mockRejectedValueOnce(new Error("didn't grant write permission"));
  expect(await deleteScreenshots(db, mixed)).toBe(false);
  expect(deleteImported).not.toHaveBeenCalled();
  expect(await countScreenshots(db)).toBe(3);

  jest.mocked(findExisting).mockResolvedValue([]);
  expect(await deleteScreenshots(db, mixed)).toBe(true);
  expect(deleteImported).toHaveBeenCalledWith(['imported://a.png']);
  expect(await countScreenshots(db)).toBe(0);
});

it('tells which images are left, wherever they are', async () => {
  jest.mocked(findExisting).mockResolvedValue(['20']);
  jest.mocked(listImported).mockResolvedValue('[["imported://a.png",1,1]]');
  const shared = ['a', 'b'].map((name, id) => ({
    id,
    asset_id: null,
    uri: `imported://${name}.png`,
  }));
  expect(await findLeft([...rows, ...shared])).toEqual([rows[1], shared[0]]);
});
