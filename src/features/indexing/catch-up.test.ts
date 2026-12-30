/** @jest-environment node */
import { AppState } from 'react-native';

import {
  cancelBackgroundWork,
  drainResults,
  hasQueuedWork,
  ONLY_IN_CLOUD,
  processPending,
  scheduleBackgroundWork,
  setQueue,
  type IndexResult,
  type QueueItem,
} from '@engine';
import { migrate } from '@/db/migrations';
import { getScreenshot } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { getScreenshotFacts } from '@/features/organize/organize';
import { EMPTY_REQUEST, search } from '@/features/search/search';
import { getPhotoAccess } from '@/features/library/access';
import { openTestDatabase } from '@/test/node-database';

import { catchUp, continueInBackground, indexNewScreenshots, startIndexing } from './catch-up';
import { useIndexProgress } from './progress';

jest.mock('@/features/library/access', () => ({
  canSeePhotos: (access: string) => access !== 'off',
  getPhotoAccess: jest.fn(),
}));

const read = (id: number, text: string): IndexResult => ({
  id,
  stamp: '0@',
  text,
  hash: '0'.repeat(16),
  width: 1,
  height: 1,
  error: null,
});

let db: Database;
let close: () => void;
/** Stands in for the queue on disk. */
let queue: QueueItem[];
let results: IndexResult[];
let readImage: (item: QueueItem) => IndexResult;

beforeEach(async () => {
  ({ db, close } = await openTestDatabase());
  await migrate(db);
  jest.mocked(getPhotoAccess).mockResolvedValue('all');
  queue = [];
  results = [];
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  // Keeps retries from running on into the next test.
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'Date'] });
  readImage = (item) => read(item.id, `text of ${item.uri}`);
  jest
    .mocked(setQueue)
    .mockReset()
    .mockImplementation(async (items) => {
      queue = [...items];
    });
  jest
    .mocked(hasQueuedWork)
    .mockReset()
    .mockImplementation(async () => queue.length > 0);
  jest
    .mocked(processPending)
    .mockReset()
    .mockImplementation(async (limit) => {
      const batch = queue.splice(0, limit);
      results.push(...batch.map(readImage));
      return batch.length;
    });
  jest
    .mocked(drainResults)
    .mockReset()
    .mockImplementation(async (save) => {
      const page = results;
      await save(page);
      results = [];
      return page.length;
    });
});
afterEach(() => {
  jest.useRealTimers();
  close();
});

const add = (count: number) =>
  db.write((tx) =>
    tx.execAsync(`
      WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO screenshots (id, uri, taken_at) SELECT i, 'shot' || i, i FROM n`),
  );
const found = async (text: string) =>
  (await search(db, { ...EMPTY_REQUEST, text }, { limit: 100 })).items.map((row) => row.id);

it('reads everything that is left, newest first, even if the queue was lost', async () => {
  await add(45);
  await catchUp(db);
  expect(jest.mocked(setQueue).mock.calls[0]?.[0][0]).toMatchObject({ id: 45, uri: 'shot45' });
  expect((await found('text')).length).toBe(45);
  expect(useIndexProgress.getState().remaining).toBe(0);
});

it('stores what the background worker finished before doing more', async () => {
  await add(2);
  results = [read(2, 'Boarding pass from the background')];
  await catchUp(db);
  expect(await found('background')).toEqual([2]);
  expect((await getScreenshotFacts(db, 2))?.category).toBe('travel');
  expect(jest.mocked(setQueue).mock.calls).toEqual([[[{ id: 1, stamp: '0@', uri: 'shot1' }]]]);
});

it('does not refill the queue while the phone is too hot', async () => {
  await add(3);
  queue = [{ id: 1, stamp: '0@', uri: 'shot1' }];
  jest.mocked(processPending).mockResolvedValue(0);
  await catchUp(db);
  expect(setQueue).not.toHaveBeenCalled();
});

it('puts new screenshots before older ones that still wait', async () => {
  await add(3);
  queue = [{ id: 1, stamp: '0@', uri: 'shot1' }];
  await indexNewScreenshots(db);
  expect(jest.mocked(setQueue).mock.calls[0]?.[0].map((item) => item.id)).toEqual([3, 2, 1]);
});

it('leaves photos in line while there is no access to them', async () => {
  await add(2);
  await db.write((tx) => tx.runAsync("UPDATE screenshots SET asset_id = 'a' WHERE id = 1", []));
  queue = [{ id: 1, stamp: '0@a', uri: 'shot1' }];
  jest.mocked(getPhotoAccess).mockResolvedValue('off');
  await catchUp(db);
  expect(await getScreenshot(db, 1)).toMatchObject({ status: 0 });
  expect(await found('text')).toEqual([2]);
  expect(useIndexProgress.getState().remaining).toBe(0);

  jest.mocked(getPhotoAccess).mockResolvedValue('all');
  await catchUp(db);
  expect(jest.mocked(setQueue).mock.lastCall?.[0]).toMatchObject([{ id: 1 }]);
});

it('stops after an image that cannot be read', async () => {
  await add(1);
  readImage = (item) => ({ id: item.id, stamp: item.stamp, error: 'Not a readable image' });
  await catchUp(db);
  expect(await getScreenshot(db, 1)).toMatchObject({ status: 2 });
  await startIndexing(db);
  expect(setQueue).toHaveBeenCalledTimes(1);
});

it('tries images that were only in iCloud again after a restart', async () => {
  await add(1);
  readImage = (item) => ({ id: item.id, stamp: item.stamp, error: ONLY_IN_CLOUD });
  await catchUp(db);
  expect(await getScreenshot(db, 1)).toMatchObject({ status: 3 });
  readImage = (item) => read(item.id, 'back again');
  await startIndexing(db);
  expect(await found('back')).toEqual([1]);
});

it('tries images that are only in iCloud again at most once a day', async () => {
  await add(1);
  const readAgain = jest.fn((item: QueueItem): IndexResult => ({
    id: item.id,
    stamp: item.stamp,
    error: ONLY_IN_CLOUD,
  }));
  readImage = readAgain;
  await catchUp(db);
  await startIndexing(db);
  expect(readAgain).toHaveBeenCalledTimes(2);
  await startIndexing(db);
  expect(readAgain).toHaveBeenCalledTimes(2);
  const later = Date.now() + 25 * 60 * 60 * 1000;
  jest.spyOn(Date, 'now').mockReturnValue(later);
  await startIndexing(db);
  jest.mocked(Date.now).mockRestore();
  expect(readAgain).toHaveBeenCalledTimes(3);
  // The clock was wrong before.
  await startIndexing(db);
  expect(readAgain).toHaveBeenCalledTimes(4);
});

describe('while the app is away', () => {
  const original = AppState.currentState;
  const setState = (state: typeof original) => {
    AppState.currentState = state;
  };
  beforeEach(() => {
    jest.mocked(scheduleBackgroundWork).mockClear();
    jest.mocked(cancelBackgroundWork).mockClear();
  });
  afterEach(() => setState(original));

  it('lets the system go on, and goes on itself afterwards', async () => {
    await add(45);
    const finishBatch = jest.mocked(processPending).getMockImplementation()!;
    jest.mocked(processPending).mockImplementationOnce(async (limit) => {
      setState('background');
      return finishBatch(limit);
    });
    await catchUp(db);
    expect((await found('text')).length).toBe(20);
    expect(scheduleBackgroundWork).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    setState('active');
    await catchUp(db);
    expect((await found('text')).length).toBe(45);
    expect(cancelBackgroundWork).toHaveBeenCalledTimes(1);
    await catchUp(db);
    expect(cancelBackgroundWork).toHaveBeenCalledTimes(1);
  });

  it('never wakes the app when everything is read', async () => {
    await add(1);
    await catchUp(db);
    await continueInBackground();
    expect(scheduleBackgroundWork).not.toHaveBeenCalled();
  });

  it('keeps what it has read when background work cannot be scheduled', async () => {
    await add(25);
    setState('background');
    jest.mocked(scheduleBackgroundWork).mockRejectedValueOnce(new Error('not permitted'));
    await catchUp(db);
    expect((await found('text')).length).toBe(20);
  });
});

it('never saves the same page of results twice at once', async () => {
  jest.useRealTimers();
  let running = 0;
  jest.mocked(drainResults).mockImplementation(async () => {
    running += 1;
    expect(running).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running -= 1;
    return 0;
  });
  await Promise.all([catchUp(db), indexNewScreenshots(db)]);
});

it('stores finished work even when reading fails', async () => {
  await add(2);
  queue = [{ id: 1, stamp: '0@', uri: 'shot1' }];
  jest.mocked(processPending).mockImplementation(async () => {
    results = [read(2, 'from the background')];
    throw new Error('recognizer not ready');
  });
  await expect(catchUp(db)).rejects.toThrow('recognizer not ready');
  expect(await found('background')).toEqual([2]);
});

it('goes on by itself after a problem', async () => {
  await add(1);
  jest.mocked(processPending).mockRejectedValueOnce(new Error('recognizer not ready'));
  queue = [{ id: 1, stamp: '0@', uri: 'shot1' }];
  await expect(catchUp(db)).rejects.toThrow('recognizer not ready');
  expect(await found('text')).toEqual([]);
  await jest.advanceTimersByTimeAsync(5_000);
  expect(await found('text')).toEqual([1]);
  expect(jest.getTimerCount()).toBe(0);
});

it('gives up after a few tries until the app is used again', async () => {
  await add(1);
  jest.mocked(processPending).mockRejectedValue(new Error('recognizer not ready'));
  await expect(catchUp(db)).rejects.toThrow();
  for (let i = 0; i < 8; i += 1) await jest.advanceTimersByTimeAsync(120_000);
  expect(jest.getTimerCount()).toBe(0);
  expect(processPending).toHaveBeenCalledTimes(5);
});
