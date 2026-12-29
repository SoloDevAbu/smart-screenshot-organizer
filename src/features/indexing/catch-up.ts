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

/**
 * Stores what the background worker finished, then does the rest of the queue now. Background work
 * is only a bonus on top of this, because the system may delay it or never run it.
 */
export const catchUp = coalesce(async (db: Database): Promise<void> => {
  await save(db);
  await processQueue(db);
  // The database decides what is left. This also repairs a queue that a crash left incomplete. An
  // unfinished queue means that the phone is too hot to go on.
  if (!(await hasQueuedWork()) && (await fillQueue(db)) > 0) await processQueue(db);
});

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
