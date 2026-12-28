/** @jest-environment node */
import { drainResults, processPending, scheduleBackgroundWork, type IndexResult } from '@engine';
import { migrate } from '@/db/migrations';
import { getScreenshotFacts } from '@/features/organize/organize';
import { EMPTY_REQUEST, search } from '@/features/search/search';
import { openTestDatabase } from '@/test/node-database';

import { catchUp, startIndexing } from './catch-up';

const finished = (id: number, text: string): IndexResult => ({
  id,
  text,
  hash: '0'.repeat(16),
  width: 1,
  height: 1,
  error: null,
});

it('stores earlier background results before and new ones after processing', async () => {
  const { db, close } = await openTestDatabase();
  await migrate(db);
  await db.write((tx) =>
    tx.execAsync("INSERT INTO screenshots (id, uri, taken_at) VALUES (1, 'a', 1), (2, 'b', 2)"),
  );
  let waiting = [finished(1, 'Boarding pass from the background')];
  jest.mocked(drainResults).mockImplementation(async (save) => {
    const results = waiting;
    waiting = [];
    await save(results);
    return results.length;
  });
  let left = 1;
  jest.mocked(processPending).mockImplementation(async () => {
    if (left === 0) return 0;
    left -= 1;
    waiting = [finished(2, 'from the foreground')];
    return 1;
  });

  await Promise.all([catchUp(db), catchUp(db)]);

  expect(processPending).toHaveBeenCalledTimes(2);
  const { items } = await search(db, { ...EMPTY_REQUEST, text: 'from' });
  expect(items.map((row) => row.id).sort()).toEqual([1, 2]);
  expect((await getScreenshotFacts(db, 1))?.category).toBe('travel');
  close();
});

it('still indexes now when background work cannot be scheduled', async () => {
  const { db, close } = await openTestDatabase();
  await migrate(db);
  jest.mocked(scheduleBackgroundWork).mockRejectedValueOnce(new Error('not permitted'));
  jest.mocked(processPending).mockReset().mockResolvedValue(0);
  await startIndexing(db);
  expect(processPending).toHaveBeenCalled();
  close();
});

it('stores what the background worker finished while the app waited for its turn', async () => {
  const { db, close } = await openTestDatabase();
  await migrate(db);
  jest.mocked(drainResults).mockReset().mockResolvedValue(0);
  jest.mocked(processPending).mockReset().mockResolvedValue(0);
  await catchUp(db);
  expect(drainResults).toHaveBeenCalledTimes(2);

  jest.mocked(processPending).mockRejectedValue(new Error('recognizer not ready'));
  await expect(catchUp(db)).rejects.toThrow('recognizer not ready');
  expect(drainResults).toHaveBeenCalledTimes(4);
  close();
});
