/** @jest-environment node */
import { openTestDatabase } from '@/test/node-database';

import { syncImported } from './imported-sync';
import { syncLibrary } from './library-sync';
import { migrate } from './migrations';

const file = (name: string, received: number) => [`imported://${name}.png`, received, 7];

it('follows the files, keeps what is known about them and leaves photos alone', async () => {
  const { db, close } = await openTestDatabase();
  await migrate(db);
  await db.write((tx) =>
    tx.execAsync(`INSERT INTO screenshots (asset_id, uri, taken_at) VALUES ('p', 'ph://p', 5)`),
  );
  const first = JSON.stringify([file('a', 100), file('b', 200)]);
  expect(await syncImported(db, first)).toEqual({ added: 2, removed: 0 });
  await db.write((tx) =>
    tx.execAsync(`UPDATE screenshots SET text = 'read', status = 1 WHERE uri LIKE '%/b.png'`),
  );
  expect(await syncImported(db, first)).toEqual({ added: 0, removed: 0 });
  const second = JSON.stringify([file('b', 200), file('c', 300)]);
  expect(await syncImported(db, second)).toEqual({ added: 1, removed: 1 });
  // A photo library without any of them does not remove them either.
  await syncLibrary(db, {
    items: '[]',
    volumes: [''],
    index: '',
    uriPrefix: 'ph://',
    isEverythingShared: true,
  });
  expect(
    await db.getAllAsync('SELECT uri, taken_at, byte_size, text, status FROM screenshots', []),
  ).toEqual([
    { uri: 'imported://b.png', taken_at: 200, byte_size: 7, text: 'read', status: 1 },
    { uri: 'imported://c.png', taken_at: 300, byte_size: 7, text: '', status: 0 },
  ]);
  close();
});
