/** @jest-environment node */
import { DatabaseSync } from 'node:sqlite';

import { openTestDatabase } from '@/test/node-database';

import { syncLibrary, type Listing } from './library-sync';
import { migrate } from './migrations';
import { countScreenshots, getScreenshot, listScreenshots } from './screenshots';
import type { Database } from './types';
import { EMPTY_REQUEST, search } from '@/features/search/search';

let db: Database;
let close: () => void;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
});
afterEach(() => close());

type Photo = [
  id: string,
  taken: number,
  modified: number,
  width: number,
  height: number,
  bytes: number | null,
  volume: string,
];
const photo = (id: number, taken = id, bytes = 1000 + id, volume = 'phone'): Photo => [
  String(id),
  taken,
  taken,
  1080,
  2400,
  bytes,
  volume,
];
const sync = (photos: Photo[], options: Partial<Listing> = {}) =>
  syncLibrary(db, {
    items: JSON.stringify(photos),
    volumes: ['phone'],
    index: 'first',
    uriPrefix: 'content://',
    isEverythingShared: true,
    ...options,
  });
const uris = async () => (await listScreenshots(db, 100)).map((row) => row.uri);
const sql = (text: string) => db.write((tx) => tx.execAsync(text));

it('adds new screenshots and does nothing the second time', async () => {
  const photos = [photo(11), photo(12)];
  expect(await sync(photos)).toEqual({ hasChanged: true, needsIndexing: true });
  expect(await listScreenshots(db, 100)).toMatchObject([
    { uri: 'content://12', asset_id: '12', taken_at: 12, byte_size: 1012, status: 0 },
    { uri: 'content://11' },
  ]);
  expect(await sync(photos)).toEqual({ hasChanged: false, needsIndexing: false });
});

it('removes deleted screenshots, but not images from other apps', async () => {
  await sync([photo(1), photo(2)]);
  await sql("INSERT INTO screenshots (uri, taken_at) VALUES ('file:///shared.png', 9)");
  expect(await sync([photo(2)])).toEqual({ hasChanged: true, needsIndexing: false });
  expect(await uris()).toEqual(['file:///shared.png', 'content://2']);
});

it('reads an edited screenshot again and keeps everything else', async () => {
  await sync([photo(1)]);
  await sql("UPDATE screenshots SET status = 1, text = 'old', is_favorite = 1");
  await sync([['1', 1, 500, 100, 200, null, 'phone']]);
  expect(await getScreenshot(db, 1)).toMatchObject({
    status: 0,
    is_favorite: 1,
    width: 100,
    modified_at: 500,
    byte_size: 1001,
  });
});

it('hides what is no longer shared and brings it back unharmed', async () => {
  await sync([photo(1), photo(2)]);
  await sql("UPDATE screenshots SET text = 'ticket', is_favorite = 1, status = 2 WHERE id = 1");
  await sync([photo(2)], { isEverythingShared: false });
  expect(await uris()).toEqual(['content://2']);
  expect((await search(db, { ...EMPTY_REQUEST, text: 'ticket' })).items).toEqual([]);
  expect(await countScreenshots(db)).toBe(1);

  expect(await sync([photo(1), photo(2)])).toEqual({ hasChanged: true, needsIndexing: true });
  expect(await getScreenshot(db, 1)).toMatchObject({ is_favorite: 1, is_available: 1, status: 0 });
});

it('follows a moved screenshot to its new id', async () => {
  await sync([photo(1), photo(2)]);
  await sql('UPDATE screenshots SET is_favorite = 1, status = 1');
  await sync([photo(2), photo(77, 1, 1001)]);
  expect(await getScreenshot(db, 1)).toMatchObject({
    asset_id: '77',
    uri: 'content://77',
    is_favorite: 1,
    status: 1,
  });
});

it('follows all screenshots when Android hands out new ids', async () => {
  await sync([photo(1, 10, 100), photo(2, 20, 200), photo(3, 30, 300)]);
  await sql("UPDATE screenshots SET text = 'shot at ' || taken_at, status = 1");
  await sync([photo(3, 10, 100), photo(1, 20, 200), photo(2, 30, 300)], { index: 'second' });
  const rows = await db.getAllAsync('SELECT asset_id, text FROM screenshots ORDER BY taken_at', []);
  expect(rows).toEqual([
    { asset_id: '3', text: 'shot at 10' },
    { asset_id: '1', text: 'shot at 20' },
    { asset_id: '2', text: 'shot at 30' },
  ]);
});

it('keeps everything on a memory card that was taken out', async () => {
  const card = photo(1, 1, 50, 'card');
  await sync([card, photo(2)], { volumes: ['phone', 'card'] });
  await sql("UPDATE screenshots SET is_favorite = 1, status = 1; INSERT INTO tags VALUES (1, 'a')");
  await sql('INSERT INTO screenshot_tags SELECT id, 1 FROM screenshots');
  await sync([]);
  expect(await db.getAllAsync('SELECT asset_id, is_available FROM screenshots', [])).toEqual([
    { asset_id: '1', is_available: 0 },
  ]);
  await sync([card], { volumes: ['phone', 'card'] });
  expect(await listScreenshots(db, 9)).toMatchObject([
    { asset_id: '1', is_favorite: 1, status: 1 },
  ]);
  expect(await db.getAllAsync('SELECT * FROM screenshot_tags', [])).toHaveLength(1);
});

it('keeps an edited screenshot even when its date and size changed', async () => {
  await sync([photo(1, 1000)]);
  await sql('UPDATE screenshots SET is_favorite = 1');
  await sync([['1', 5000, 9000, 900, 900, 77, 'phone']]);
  expect(await getScreenshot(db, 1)).toMatchObject({ is_favorite: 1, taken_at: 5000, status: 0 });
});

it('deletes nothing right after Android rebuilt its index', async () => {
  await sync([photo(1), photo(2)]);
  await sync([photo(1)], { index: 'second' });
  expect(await getScreenshot(db, 2)).toMatchObject({ is_available: 0 });
  await sync([photo(1), photo(9, 2, 1002)], { index: 'second' });
  expect(await getScreenshot(db, 2)).toMatchObject({ is_available: 1, asset_id: '9' });
});

it('tries a moved screenshot again when its old address had failed', async () => {
  await sync([photo(1)]);
  await sql('UPDATE screenshots SET status = 2');
  await sync([photo(5, 1, 1001)]);
  expect(await getScreenshot(db, 1)).toMatchObject({ asset_id: '5', status: 0 });
});

it('does not guess when two images fit', async () => {
  await sync([photo(1, 5, 50)]);
  await sync([photo(8, 5, 50), photo(9, 5, 50)]);
  expect((await uris()).sort()).toEqual(['content://8', 'content://9']);
  expect(await getScreenshot(db, 1)).toBeNull();
});

it('pages without gaps when dates are equal', async () => {
  await sync([1, 2, 3, 4, 5].map((id) => photo(id, 7)));
  const first = await listScreenshots(db, 2);
  const second = await listScreenshots(db, 2, first[1]);
  const third = await listScreenshots(db, 2, second[1]);
  const ids = [...first, ...second, ...third].map((row) => row.id);
  expect(new Set(ids).size).toBe(5);
});

it('handles 10,000 screenshots quickly', async () => {
  const photos = Array.from({ length: 10_000 }, (_, i) => photo(i + 1));
  await sync(photos);
  await sql("UPDATE screenshots SET text = printf('%.500c', 'x'), status = 1");
  const startedAt = performance.now();
  await sync([...photos.slice(1), photo(10_001)]);
  const elapsed = performance.now() - startedAt;
  expect(await countScreenshots(db)).toBe(10_000);
  // Generous, for slow machines. A step without an index takes many seconds.
  expect(elapsed).toBeLessThan(1500);
});

it('works while something else is being read', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const own = await openTestDatabase(sqlite);
  await migrate(own.db);
  const listing = { volumes: [''], index: '', uriPrefix: '', isEverythingShared: true };
  await syncLibrary(own.db, { ...listing, items: '[["1",1,1,1,1,1,""],["2",2,2,1,1,1,""]]' });
  const reading = sqlite.prepare('SELECT id FROM screenshots').iterate();
  reading.next();
  await syncLibrary(own.db, { ...listing, items: '[["1",1,1,1,1,1,""]]' });
  expect(await countScreenshots(own.db)).toBe(1);
  own.close();
});
