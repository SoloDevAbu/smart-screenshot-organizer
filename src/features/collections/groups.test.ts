/** @jest-environment node */
import { migrate } from '@/db/migrations';
import type { Database } from '@/db/types';
import { chooseCategories } from '@/features/organize/organize';
import { openTestDatabase } from '@/test/node-database';

import { countFavorites, listAlbum, listAlbumIds } from './album';
import {
  addToGroup,
  addToNewGroup,
  createGroup,
  deleteGroup,
  getGroup,
  listGroups,
  listMemberships,
  moveToCollection,
  pinCollection,
  removeFromGroup,
  renameGroup,
  setFavorite,
} from './groups';

jest.mock('@/db/database', () => ({ getDatabase: jest.fn() }));

let db: Database;
let close: () => void;
beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
  // Number 4 is on a memory card that was taken out.
  await db.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (id, asset_id, uri, taken_at, is_available)
      VALUES (1, 'a', 'uri1', 100, 1), (2, 'b', 'uri2', 300, 1), (3, 'c', 'uri3', 200, 1),
        (4, 'd', 'uri4', 400, 0)`),
  );
});
afterEach(() => close());

const names = async (kind: 'collection' | 'tag') =>
  (await listGroups(db, kind)).map((group) => group.name);

it('lists pinned collections first, with what can be seen of them', async () => {
  const trips = await createGroup(db, 'collection', '  Summer   trips ');
  const work = await createGroup(db, 'collection', 'Work');
  await createGroup(db, 'collection', 'apartment');
  await addToGroup(db, 'collection', trips, [1, 2, 3, 4, 99]);
  await pinCollection(db, work, true);
  expect(await names('collection')).toEqual(['Work', 'apartment', 'Summer trips']);
  expect(await getGroup(db, 'collection', trips)).toMatchObject({ count: 3, cover_uri: 'uri2' });
  expect(await getGroup(db, 'collection', work)).toMatchObject({ count: 0, cover_uri: null });
});

it('has each name once', async () => {
  const id = await createGroup(db, 'tag', '#Work');
  expect(await createGroup(db, 'tag', 'work')).toBe(id);
  const other = await createGroup(db, 'tag', 'Home');
  await expect(renameGroup(db, 'tag', other, 'WORK')).rejects.toThrow('already is a tag');
  await renameGroup(db, 'tag', id, 'WORK');
  expect(await names('tag')).toEqual(['Home', 'WORK']);
  await expect(createGroup(db, 'tag', ' # ')).rejects.toThrow('type a name');
});

it('files, moves and takes out many at once', async () => {
  await addToNewGroup(db, 'collection', 'One', [1, 2]);
  await addToNewGroup(db, 'collection', 'One', [2, 3]);
  const [one] = await listGroups(db, 'collection');
  const two = await createGroup(db, 'collection', 'Two');
  await addToGroup(db, 'collection', two, [1]);
  await moveToCollection(db, one!.id, two, [1, 2]);
  expect(await listMemberships(db, 'collection', [1, 2, 3])).toMatchObject([
    { name: 'One', count: 1 },
    { name: 'Two', count: 2 },
  ]);
  await moveToCollection(db, two, two, [1]);
  await removeFromGroup(db, 'collection', two, [2]);
  expect(await listAlbumIds(db, { kind: 'collection', id: two })).toEqual([1]);
});

it('keeps the screenshots of a deleted group, and forgets deleted screenshots', async () => {
  const id = await createGroup(db, 'tag', 'Work');
  await addToGroup(db, 'tag', id, [1, 2]);
  await db.write((tx) => tx.runAsync('DELETE FROM screenshots WHERE id = 1', []));
  expect(await getGroup(db, 'tag', id)).toMatchObject({ count: 1 });
  await deleteGroup(db, 'tag', id);
  expect(await getGroup(db, 'tag', id)).toBeNull();
  expect(await db.getFirstAsync('SELECT COUNT(*) AS n FROM screenshots', [])).toEqual({ n: 3 });
});

it('pages through an album, newest first', async () => {
  await setFavorite(db, [1, 2, 3, 4], true);
  expect(await countFavorites(db)).toBe(3);
  const first = await listAlbum(db, { kind: 'favorites' }, 2);
  expect(first.map((item) => item.id)).toEqual([2, 3]);
  const rest = await listAlbum(db, { kind: 'favorites' }, 2, first.at(-1));
  expect(rest.map((item) => item.id)).toEqual([1]);
  await setFavorite(db, [2], false);
  expect(await listAlbumIds(db, { kind: 'favorites' })).toHaveLength(2);
});

it('chooses a category for many, and gives only chosen ones back to automatic sorting', async () => {
  await db.write((tx) =>
    tx.runAsync(`UPDATE screenshots SET status = 1, rules_version = 1, category = 'social'`, []),
  );
  await chooseCategories(db, [1, 2], 'travel');
  await chooseCategories(db, [2, 3], null);
  expect(await db.getAllAsync('SELECT category FROM screenshots WHERE id < 4', [])).toEqual([
    { category: 'travel' },
    { category: 'other' },
    { category: 'social' },
  ]);
});

it('handles a batch of 10,000 quickly', async () => {
  await db.write((tx) =>
    tx.execAsync(`WITH RECURSIVE n (i) AS (SELECT 10 UNION ALL SELECT i + 1 FROM n WHERE i < 10009)
      INSERT INTO screenshots (id, uri, taken_at) SELECT i, 'uri' || i, i FROM n`),
  );
  const ids = Array.from({ length: 10_000 }, (_, index) => index + 10);
  const start = performance.now();
  await addToNewGroup(db, 'collection', 'All', ids);
  await addToNewGroup(db, 'tag', 'All', ids);
  await setFavorite(db, ids, true);
  expect(await listMemberships(db, 'collection', ids)).toMatchObject([{ count: 10_000 }]);
  expect(await listGroups(db, 'collection')).toMatchObject([{ count: 10_000 }]);
  expect(performance.now() - start).toBeLessThan(2000);
});
