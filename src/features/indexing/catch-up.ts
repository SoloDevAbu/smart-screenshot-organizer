import {
  drainResults,
  hasQueuedWork,
  processPending,
  scheduleBackgroundWork,
  setQueue,
} from '@engine';
import { listPending, saveIndexResults } from '@/db/screenshots';
import type { Database } from '@/db/types';
import { organizePending } from '@/features/organize/organize';
import { coalesce } from '@/lib/coalesce';

import { publishProgress } from './progress';

/** Small enough that new results become searchable while a long queue is still running. */
const BATCH = 20;

/** Waits before reading goes on by itself after a problem or a hot phone, in milliseconds. */
const RETRY_AFTER = [5_000, 15_000, 60_000, 120_000];

/** One at a time: two at once would both remove the same page of results. */
const save = coalesce(async (db: Database): Promise<void> => {
  const saved = await drainResults((results) => saveIndexResults(db, results));
  const sorted = await organizePending(db);
  if (saved > 0 || sorted > 0) await publishProgress(db);
});

/** Queues every screenshot that has not been read, the newest first. Resolves with how many. */
async function fillQueue(db: Database): Promise<number> {
  const items = await listPending(db);
  if (items.length > 0) {
    await setQueue(items);
    await publishProgress(db);
  }
  return items.length;
}

async function processQueue(db: Database): Promise<void> {
  let finished = 0;
  do {
    try {
      finished = await processPending(BATCH);
    } finally {
      // Also after 0 or an error: the background worker takes turns and may have finished some.
      await save(db);
    }
  } while (finished > 0);
}

let retry: ReturnType<typeof setTimeout> | undefined;

const work = coalesce(async (db: Database, tries: number): Promise<void> => {
  clearTimeout(retry);
  let isUnfinished = true;
  try {
    await save(db);
    await processQueue(db);
    // The database decides what is left. This also repairs a queue that a crash left incomplete. An
    // unfinished queue means that the phone is too hot to go on.
    if (!(await hasQueuedWork()) && (await fillQueue(db)) > 0) await processQueue(db);
    isUnfinished = await hasQueuedWork();
  } catch (error) {
    // Stays in the phone's own log. Without it, nobody could tell why reading stopped.
    // eslint-disable-next-line no-console
    console.error(
      'Reading screenshots stopped:',
      error instanceof Error ? error.message : 'unknown',
    );
    throw error;
  } finally {
    const pause = RETRY_AFTER[tries];
    // Otherwise the rest would wait until the person leaves the app and comes back.
    if (isUnfinished && pause !== undefined) {
      retry = setTimeout(() => void work(db, tries + 1).catch(() => undefined), pause);
    }
  }
});

/**
 * Stores what the background worker finished, then does the rest of the queue now. Background work
 * is only a bonus on top of this, because the system may delay it or never run it.
 */
export const catchUp = (db: Database): Promise<void> => work(db, 0);

/** Puts new screenshots at the front of the queue and starts reading them. */
export async function indexNewScreenshots(db: Database): Promise<void> {
  await save(db);
  await fillQueue(db);
  await catchUp(db);
}

export async function startIndexing(db: Database): Promise<void> {
  await db.write((tx) => tx.runAsync('UPDATE screenshots SET status = 0 WHERE status = 3', []));
  await publishProgress(db);
  await Promise.allSettled([scheduleBackgroundWork(), catchUp(db)]);
}
